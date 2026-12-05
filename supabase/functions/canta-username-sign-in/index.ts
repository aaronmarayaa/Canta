import { createClient } from 'npm:@supabase/supabase-js@2.119.2'
import { loginDomain, normalizeUsername, validUsername } from '../_shared/username.ts'

const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, x-client-info, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'no-store',
}
const reply = (data: object, status: number) => Response.json(data, { headers, status })
const rejected = () => reply({ error: 'Invalid username or password.' }, 401)

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response(null, { headers, status: 204 })
  if (request.method !== 'POST') return reply({ error: 'Use POST.' }, 405)
  try {
    const body = await request.json().catch(() => null)
    const username = normalizeUsername(body?.username)
    if (!validUsername.test(username) || typeof body?.password !== 'string' || !body.password || body.password.length > 4096) return rejected()

    const url = Deno.env.get('SUPABASE_URL')!
    const auth = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
    const service = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth })
    const lookup = await service.rpc('canta_login_identity', { p_username: username }).maybeSingle<{ id: string; email: string }>()
    if (lookup.error) return reply({ error: 'Sign-in is temporarily unavailable.' }, 503)

    const client = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { auth })
    const { data, error } = await client.auth.signInWithPassword({
      email: lookup.data?.email ?? `unknown@${loginDomain}`, password: body.password,
    })
    if (error?.status === 429) return reply({ error: 'Too many attempts. Try again later.' }, 429)
    if (error && (!error.status || error.status >= 500)) return reply({ error: 'Sign-in is temporarily unavailable.' }, 503)
    if (error || !lookup.data || !data.session || data.user?.id !== lookup.data.id) return rejected()
    return reply({ access_token: data.session.access_token, refresh_token: data.session.refresh_token }, 200)
  } catch {
    return reply({ error: 'Sign-in is temporarily unavailable.' }, 503)
  }
})
