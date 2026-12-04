import { createClient } from 'npm:@supabase/supabase-js@2.119.2'

const maxBytes = 5 * 1024 * 1024
const groups = new Set(['central-east', 'north-west', 'south'])
const uuidPart = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}'
const uuid = new RegExp(`^${uuidPart}$`)
const photoPath = new RegExp(`^(canta/practice/${uuidPart}/${uuidPart}/${uuidPart})\\.(jpg|png|webp)$`)
const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, x-client-info, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'no-store',
}

function reply(data: unknown, status = 200) {
  return Response.json(data, { status, headers })
}

async function sign(fields: Record<string, string>, secret: string) {
  const value = Object.keys(fields).sort().map((key) => `${key}=${fields[key]}`).join('&')
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value + secret))
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers })
  if (request.method !== 'POST') return reply({ error: 'Use POST.' }, 405)

  try {
    const token = request.headers.get('Authorization')?.match(/^Bearer (\S+)$/i)?.[1]
    if (!token) return reply({ error: 'Sign in to use practice photos.' }, 401)
    const db = createClient(Deno.env.get('SUPABASE_URL')!, request.headers.get('apikey') || Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    })
    const { data: { user }, error: authError } = await db.auth.getUser(token)
    if (authError || !user) return reply({ error: 'Sign in again to use practice photos.' }, 401)

    const body = await request.json().catch(() => null)
    if (typeof body?.id !== 'string' || !uuid.test(body.id)) return reply({ error: 'Invalid practice ID.' }, 400)
    const cloud = URL.parse(Deno.env.get('CLOUDINARY_URL') ?? '')
    if (cloud?.protocol !== 'cloudinary:' || !/^[a-z0-9_-]+$/.test(cloud.hostname) || !cloud.username || !cloud.password) {
      return reply({ error: 'Set the CLOUDINARY_URL secret in Supabase.' }, 503)
    }

    const key = decodeURIComponent(cloud.username)
    const secret = decodeURIComponent(cloud.password)
    const api = `https://api.cloudinary.com/v1_1/${cloud.hostname}`
    const timestamp = Math.floor(Date.now() / 1000)

    if (body.action === 'view') {
      const { data, error } = await db.from('canta_practice_sessions').select('photo_path').eq('id', body.id).maybeSingle()
      if (error) return reply({ error: 'Could not open the practice photo. Try again.' }, 502)
      const match = photoPath.exec(data?.photo_path ?? '')
      if (!match) return reply({ error: 'This practice photo is unavailable.' }, 404)
      const fields = {
        public_id: match[1], format: match[2], type: 'authenticated', attachment: 'false',
        timestamp: String(timestamp), expires_at: String(timestamp + 900),
      }
      const query = new URLSearchParams({ ...fields, api_key: key, signature: await sign(fields, secret) })
      return reply({ url: `${api}/image/download?${query}` })
    }

    const { action, id, group, photoId, extension, size } = body
    const format = extension === 'jpeg' ? 'jpg' : extension
    if ((action !== 'begin' && action !== 'finish') || !groups.has(group) || typeof photoId !== 'string' || !uuid.test(photoId)
      || !['jpg', 'png', 'webp'].includes(format) || !Number.isSafeInteger(size) || size <= 0 || size > maxBytes) {
      return reply({ error: 'Choose a choir group and a JPEG, PNG, or WebP photo up to 5 MB.' }, 400)
    }

    const { data: profile, error: profileError } = await db.from('canta_profiles').select('role,group_id').eq('id', user.id).maybeSingle()
    if (profileError) return reply({ error: 'Could not check your choir group. Try again.' }, 502)
    if (profile?.role !== 'organizer' && !(profile?.role === 'member' && profile.group_id === group)) {
      return reply({ error: 'You can add practice photos for your own group.' }, 403)
    }
    const publicId = `canta/practice/${user.id}/${id}/${photoId}`

    if (action === 'begin') {
      const fields = {
        public_id: publicId, allowed_formats: format, type: 'authenticated', overwrite: 'false', timestamp: String(timestamp),
      }
      return reply({ endpoint: `${api}/image/upload`, fields: { ...fields, api_key: key, signature: await sign(fields, secret) } })
    }

    if (!body.practice || typeof body.practice !== 'object' || Array.isArray(body.practice)) {
      return reply({ error: 'Enter the practice details and try again.' }, 400)
    }
    const cloudHeaders = { Authorization: `Basic ${btoa(`${key}:${secret}`)}` }
    const asset = await fetch(`${api}/resources/image/authenticated/${encodeURIComponent(publicId)}`, {
      headers: cloudHeaders, signal: AbortSignal.timeout(15_000),
    })
    if (asset.status === 404) return reply({ error: 'Cloudinary could not find the uploaded photo. Check the format and try again.' }, 422)
    if (!asset.ok) return reply({ error: 'Could not verify the uploaded photo. Try again.' }, 502)
    const uploaded = await asset.json()
    if (uploaded.public_id !== publicId || uploaded.type !== 'authenticated' || uploaded.resource_type !== 'image'
      || uploaded.format !== format || !Number.isSafeInteger(uploaded.bytes) || uploaded.bytes <= 0 || uploaded.bytes > maxBytes) {
      return reply({ error: 'The uploaded photo does not match the selected file.' }, 422)
    }

    const path = `${publicId}.${format}`
    const { data, error } = await db.rpc('canta_log_practice_with_photo', {
      ...body.practice, p_id: id, p_group_id: group, p_photo_path: path,
    })
    if (!error && data === path) return reply({ saved: true })

    if (!error || ['22023', '23503', '23514', '42501', 'P0001', 'PGRST202'].includes(error.code)) {
      await fetch(`${api}/image/destroy`, {
        method: 'POST', headers: cloudHeaders, signal: AbortSignal.timeout(5000),
        body: new URLSearchParams({ public_id: publicId, type: 'authenticated', invalidate: 'true' }),
      }).catch(() => undefined)
    }
    if (error?.code === 'PGRST202') return reply({ error: 'Apply the practice photos migration in Supabase.' }, 503)
    if (error) return reply({ error: 'Could not save the practice. Check the group and practice details, then try again.' }, 422)
    return reply({ saved: true })
  } catch {
    return reply({ error: 'The practice photo service is unavailable. Try again.' }, 502)
  }
})
