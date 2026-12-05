import { createClient, type AdminUserAttributes } from 'npm:@supabase/supabase-js@2.119.2'
import { loginDomain, normalizeUsername, validUsername } from '../_shared/username.ts'

const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, x-client-info, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'no-store',
}
const idPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const reply = (data: object, status = 200) => Response.json(data, { headers, status })

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response(null, { headers, status: 204 })
  if (request.method !== 'POST') return reply({ error: 'Use POST.' }, 405)
  try {
    const token = request.headers.get('Authorization')?.match(/^Bearer (\S+)$/i)?.[1]
    if (!token) return reply({ error: 'Sign in to manage accounts.' }, 401)
    const url = Deno.env.get('SUPABASE_URL')!
    const auth = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
    const caller = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
      auth, global: { headers: { Authorization: `Bearer ${token}` } },
    })
    const { data: { user }, error: authError } = await caller.auth.getUser(token)
    if (authError || !user) return reply({ error: 'Sign in again to manage accounts.' }, 401)
    const permission = await caller.from('canta_profiles').select('is_admin').eq('id', user.id).maybeSingle()
    if (permission.error) return reply({ error: 'Could not check admin access.' }, 503)
    if (permission.data?.is_admin !== true) return reply({ error: 'Admin access required.' }, 403)

    const body = await request.json().catch(() => null)
    if (!body || !['create', 'edit', 'password', 'archive', 'restore'].includes(body.action)) {
      return reply({ error: 'Choose an account action.' }, 400)
    }
    const { action, id } = body
    const service = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth })
    let previousUsername: string | null = null
    if (action !== 'create') {
      if (typeof id !== 'string' || !idPattern.test(id)) return reply({ error: 'Choose a valid account.' }, 400)
      const target = await service.from('canta_profiles').select('is_admin,username').eq('id', id).maybeSingle()
      if (target.error) return reply({ error: 'Could not check this account.' }, 503)
      previousUsername = target.data?.username ?? null
      if (id === user.id || target.data?.is_admin) {
        const editingSelf = id === user.id && (action === 'password' || (action === 'edit' && body.role === 'organizer' && body.group === null))
        if (!editingSelf) return reply({ error: 'Admin accounts are protected. You can edit your own details and password.' }, 403)
      }
    }

    const attributes: AdminUserAttributes = {}
    if (action === 'create' || action === 'edit') {
      const name = typeof body.name === 'string' ? body.name.trim() : ''
      const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
      const username = body.username === undefined ? previousUsername ?? '' : normalizeUsername(body.username)
      if (!name || name.length > 100) return reply({ error: 'Enter a full name.' }, 400)
      if (email && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.endsWith(`@${loginDomain}`))) {
        return reply({ error: 'Enter a valid recovery email or leave it blank.' }, 400)
      }
      if ((action === 'create' || previousUsername || !email || username) && !validUsername.test(username)) {
        return reply({ error: 'Enter a username of 3–32 letters, numbers, periods, underscores, or hyphens. Start with a letter or number.' }, 400)
      }
      if (username && username !== previousUsername) {
        const lookup = await service.rpc('canta_login_identity', { p_username: username }).maybeSingle()
        if (lookup.error) return reply({ error: 'Could not check the username.' }, 503)
        if (lookup.data && lookup.data.id !== id) return reply({ error: 'This username is already in use.' }, 409)
      }
      if (typeof body.role !== 'string' || !body.role || body.role.length > 100) return reply({ error: 'Choose a role.' }, 400)
      const role = await caller.from('canta_roles').select('id,access_level').eq('id', body.role).maybeSingle()
      if (role.error) return reply({ error: 'Could not check the selected role.' }, 503)
      if (!role.data) return reply({ error: 'The selected role no longer exists.' }, 400)
      if (role.data.access_level === 'member') {
        if (typeof body.group !== 'string' || !body.group || body.group.length > 100) return reply({ error: 'Choose a choir group.' }, 400)
        const group = await caller.from('canta_groups').select('id').eq('id', body.group).maybeSingle()
        if (group.error) return reply({ error: 'Could not check the selected choir group.' }, 503)
        if (!group.data) return reply({ error: 'The selected choir group no longer exists.' }, 400)
      } else if (body.group !== null) {
        return reply({ error: 'Organizer roles cover all choir groups.' }, 400)
      }
      const accountId = action === 'create' ? crypto.randomUUID() : id
      if (action === 'create') attributes.id = accountId
      attributes.email = email || `${accountId}@${loginDomain}`
      attributes.email_confirm = true
      attributes.app_metadata = { canta_managed_profile: { name, username, role: role.data.access_level, role_id: role.data.id, group: body.group, revision: crypto.randomUUID() } }
    }
    if (action === 'password' || action === 'create') {
      if (typeof body.password !== 'string' || body.password.length < 8 || new TextEncoder().encode(body.password).length > 72) {
        return reply({ error: 'Use at least 8 characters and at most 72 bytes for the password.' }, 400)
      }
      attributes.password = body.password
    }
    if (action === 'archive') attributes.ban_duration = '876000h'
    if (action === 'restore') attributes.ban_duration = 'none'
    const { error } = action === 'create'
      ? await service.auth.admin.createUser(attributes)
      : await service.auth.admin.updateUserById(id, attributes)
    if (error) {
      if (['email_exists', 'user_already_exists'].includes(error.code ?? '')) return reply({ error: 'An account already uses this email.' }, 409)
      if (error.code === 'user_not_found') return reply({ error: 'This account no longer exists.' }, 404)
      if (error.code === 'weak_password') return reply({ error: 'Choose a stronger password.' }, 422)
      return reply({ error: 'Supabase could not save the account change. Refresh the list and try again.' }, 422)
    }
    return reply({ saved: true })
  } catch {
    return reply({ error: 'The account service is unavailable. Try again.' }, 503)
  }
})
