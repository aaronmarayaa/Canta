import { createClient } from 'npm:@supabase/supabase-js@2.119.2'

const maxAudioBytes = 100_000_000
const mediaTypes: Readonly<Record<string, string>> = {
  mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4',
  aac: 'audio/aac', ogg: 'audio/ogg', flac: 'audio/flac',
}
const audioKinds = new Set(['voice_track', 'minus_one', 'choir_demo', 'instrumental'])
const uuidPattern = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}'
const uuid = new RegExp(`^${uuidPattern}$`)
const objectPath = new RegExp(`^cloudinary:(${uuidPattern}/${uuidPattern})\\.(mp3|wav|m4a|aac|ogg|flac)$`)
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, x-client-info, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'no-store',
}

class RequestError extends Error {
  constructor(readonly status: number, message: string) {
    super(message)
  }
}

function cloudinaryConfig() {
  try {
    const url = new URL(Deno.env.get('CLOUDINARY_URL') ?? '')
    const key = decodeURIComponent(url.username)
    const secret = decodeURIComponent(url.password)
    if (url.protocol === 'cloudinary:' && /^[a-z0-9_-]+$/.test(url.hostname) && key && secret) {
      return { name: url.hostname, key, secret, api: `https://api.cloudinary.com/v1_1/${url.hostname}` }
    }
  } catch {
    // The credential value must never appear in a response or log.
  }
  throw new RequestError(503, 'Add the CLOUDINARY_URL secret to Supabase to enable audio.')
}

async function digest(value: string) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)))
}

async function signUpload(fields: Record<string, string>, secret: string) {
  const value = Object.keys(fields).sort().map((name) => `${name}=${fields[name]}`).join('&')
  return Array.from(await digest(value + secret), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

function trackInput(body: Record<string, unknown>) {
  const { fileName, kind, size } = body
  const title = typeof body.title === 'string' ? body.title.trim() : ''
  const voice = typeof body.voice === 'string' ? body.voice.trim() : ''
  if (typeof kind !== 'string' || !audioKinds.has(kind) || !title || title.length > 160 || voice.length > 60
    || Boolean(voice) !== (kind === 'voice_track') || typeof fileName !== 'string' || !fileName || fileName.length > 1024) {
    throw new RequestError(400, 'Check the recording type, file name, title, and voice part.')
  }
  const format = fileName.split('.').pop()?.toLowerCase() ?? ''
  if (!Object.hasOwn(mediaTypes, format) || typeof size !== 'number' || !Number.isSafeInteger(size) || size <= 0 || size > maxAudioBytes) {
    throw new RequestError(400, 'Choose an MP3, WAV, M4A, AAC, OGG, or FLAC file up to 100 MB.')
  }
  return { fileName, kind, size, title, voice, format }
}

function json(value: unknown, status = 200) {
  return Response.json(value, { status, headers: cors })
}

async function handle(request: Request) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })
  if (request.method !== 'POST') return json({ error: 'Use POST.' }, 405)

  try {
    const token = request.headers.get('Authorization')?.match(/^Bearer (\S+)$/i)?.[1]
    if (!token) throw new RequestError(401, 'Sign in to open study recordings.')
    const db = createClient(Deno.env.get('SUPABASE_URL')!, request.headers.get('apikey') || Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    })
    const { data: { user }, error: authError } = await db.auth.getUser(token)
    if (authError || !user) throw new RequestError(401, 'Sign in again to open study recordings.')

    const body = await request.json().catch(() => null) as Record<string, unknown> | null
    const id = body?.id
    if (typeof id !== 'string' || !uuid.test(id) || !body) throw new RequestError(400, 'Invalid recording ID.')

    if (body.action === 'play') {
      const { data, error } = await db.from('canta_song_files').select('object_path').eq('id', id).maybeSingle()
      if (error) throw new RequestError(502, 'Could not check access to this recording. Try again.')
      const path = objectPath.exec(data?.object_path ?? '')
      if (!path) throw new RequestError(404, 'This recording is no longer available.')
      const cloud = cloudinaryConfig()
      const timestamp = Math.floor(Date.now() / 1000)
      const fields = {
        public_id: `canta/${path[1]}`, format: path[2], type: 'authenticated', attachment: 'false',
        timestamp: String(timestamp), expires_at: String(timestamp + 900),
      }
      const signature = await signUpload(fields, cloud.secret)
      const query = new URLSearchParams({ ...fields, api_key: cloud.key, signature })
      return json({ url: `${cloud.api}/video/download?${query}` })
    }

    const songId = body.songId
    if (typeof songId !== 'string' || !uuid.test(songId)) throw new RequestError(400, 'Invalid song ID.')
    const { data: profile, error: profileError } = await db.from('canta_profiles').select('role').eq('id', user.id).maybeSingle()
    if (profileError) throw new RequestError(502, 'Could not check your organizer access. Try again.')
    if (profile?.role !== 'organizer') throw new RequestError(403, 'Organizer access is required to change recordings.')
    const cloud = cloudinaryConfig()
    const publicId = `canta/${songId}/${id}`
    const headers = { Authorization: `Basic ${btoa(`${cloud.key}:${cloud.secret}`)}` }

    if (body.action === 'delete') {
      const result = await db.rpc('canta_edit_study_file', { p_song_id: songId, p_file_id: id, p_action: 'delete', p_title: null })
      if (result.error) throw new RequestError(502, 'Could not remove this recording. Try again.')
      if (!objectPath.test(result.data ?? '')) throw new RequestError(404, 'Cloudinary recording not found.')
      const response = await fetch(`${cloud.api}/video/destroy`, {
        method: 'POST', headers,
        body: new URLSearchParams({ public_id: publicId, type: 'authenticated', invalidate: 'true' }),
        signal: AbortSignal.timeout(15_000),
      })
      const status = await response.json().catch(() => null)
      if (!response.ok || (status?.result !== 'ok' && status?.result !== 'not found')) {
        throw new RequestError(502, 'The library entry was removed. Select Delete again to retry Cloudinary cleanup.')
      }
      return json({ deleted: true })
    }

    if (body.action !== 'begin' && body.action !== 'finish') throw new RequestError(400, 'Unknown audio action.')
    const input = trackInput(body)
    const path = `cloudinary:${songId}/${id}.${input.format}`
    const { data: existing, error: lookupError } = await db.from('canta_song_files').select('object_path').eq('id', id).maybeSingle()
    if (lookupError) throw new RequestError(502, 'Could not check this upload. Try again.')
    if (existing) {
      if (existing.object_path !== path) throw new RequestError(409, 'Select the audio file again to start a new upload.')
      return json({ attached: true })
    }
    const { data: song, error: songError } = await db.from('canta_songs').select('id').eq('id', songId).is('removed_at', null).maybeSingle()
    if (songError) throw new RequestError(502, 'Could not check this song. Try again.')
    if (!song) throw new RequestError(404, 'This song is no longer available.')

    if (body.action === 'begin') {
      const fields = {
        allowed_formats: input.format, overwrite: 'false', public_id: publicId,
        timestamp: String(Math.floor(Date.now() / 1000)), type: 'authenticated',
      }
      const signature = await signUpload(fields, cloud.secret)
      return json({ attached: false, endpoint: `${cloud.api}/video/upload`, fields: { ...fields, api_key: cloud.key, signature } })
    }

    const asset = await fetch(`${cloud.api}/resources/video/authenticated/${encodeURIComponent(publicId)}`, {
      headers, signal: AbortSignal.timeout(15_000),
    })
    if (asset.status === 404) throw new RequestError(422, 'Cloudinary could not find that upload. Check the audio format and try again.')
    if (!asset.ok) throw new RequestError(502, 'Could not verify the Cloudinary upload. Try again.')
    const uploaded = await asset.json()
    if (uploaded.public_id !== publicId || uploaded.type !== 'authenticated' || uploaded.resource_type !== 'video'
      || uploaded.format !== input.format || uploaded.bytes !== input.size) {
      throw new RequestError(422, 'The Cloudinary recording does not match the selected file.')
    }

    let voiceId: number | null = null
    if (input.voice) {
      const part = await db.from('canta_voice_parts').upsert({ name: input.voice }, { onConflict: 'name_key', ignoreDuplicates: true })
      const { data, error } = await db.from('canta_voice_parts').select('id').eq('name_key', input.voice.toLowerCase()).maybeSingle()
      if (part.error || error || !data) throw new RequestError(502, 'Could not save the voice part. Try again.')
      voiceId = data.id
    }
    const { data: attached, error: attachError } = await db.from('canta_song_files').upsert({
      id, song_id: songId, kind: input.kind, title: input.title, voice_part_id: voiceId,
      object_path: path, media_type: mediaTypes[input.format], size_bytes: input.size,
      original_filename: input.fileName, created_by: user.id,
    }, { onConflict: 'id', ignoreDuplicates: true }).select('id').maybeSingle()
    if (attachError?.code === '23514') throw new RequestError(503, 'Apply the Cloudinary audio SQL migration in Supabase.')
    if (attachError) throw new RequestError(502, 'Could not attach the Cloudinary recording to the song. Try again.')
    if (!attached) {
      const retry = await db.from('canta_song_files').select('object_path').eq('id', id).maybeSingle()
      if (retry.error || retry.data?.object_path !== path) throw new RequestError(409, 'Select the audio file again to start a new upload.')
    }
    return json({ attached: true })
  } catch (error) {
    if (error instanceof RequestError) return json({ error: error.message }, error.status)
    return json({ error: 'The audio service is unavailable. Try again.' }, 502)
  }
}

Deno.serve(handle)
