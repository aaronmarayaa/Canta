import type { SupabaseClient } from '@supabase/supabase-js'
import { getSupabaseClient } from './supabase'
import { isDocument, pageOf, validateFile, validatePracticePhoto, type GroupId, type LibraryEntry, type PostColor, type PostKind, type Profile, type Song, type StudyFile, type StudyRepository } from './study'

type PracticeSummaryRow = {
  id: string; group_id: GroupId; starts_at: string; ends_at: string; venue: string
}
type SessionRow = PracticeSummaryRow & {
  songs: { song: Song }[]; attendance: { count: number }[]; photo_path?: string | null
}
type AttendeeRow = { singer_id: number; singer: { display_name: string } }
type PracticeListRow = PracticeSummaryRow & { songs: { song: { title: string } }[] }
type PostRow = { id: string; kind: PostKind; title: string | null; message: string | null; created_at: string; pinned_at: string | null; color: PostColor; songs: { song: Song }[] }
type PostDetailsRow = { created_at: string; creator_name: string | null }
type FileRow = { id: string; kind: StudyFile['kind']; title: string; object_path: string | null; media_type: string | null; voice: { name: string } | null }
type FolderRow = { id: string; title: string; parent_id: string | null }
type LibraryDetailsRow = { title: string; created_at: string | null; creator_name: string | null }
type FileDetailsRow = LibraryDetailsRow & { original_filename: string | null }

const bucket = 'canta-study-files'
const audioFunction = 'canta-cloudinary-audio'
const photoFunction = 'canta-cloudinary-practice-photos'
const cloudinaryPrefix = 'cloudinary:'
const songFields = 'id,title,composer'
const practiceFields = 'id,group_id,starts_at,ends_at,venue'

function studyFolder({ id, title, parent_id }: FolderRow) {
  return { id, title, parentId: parent_id }
}

function studyDetails(row: LibraryDetailsRow | null) {
  return row ? { title: row.title, createdAt: row.created_at, creatorName: row.creator_name } : null
}

function searchPattern(search: string) {
  return search.trim().replaceAll(/[%_\\*]/g, '\\$&')
}

function practiceSummary(row: PracticeSummaryRow) {
  return { id: row.id, groupId: row.group_id, startsAt: row.starts_at, endsAt: row.ends_at, venue: row.venue }
}

function requireData<T>(result: { data: T | null; error: unknown }, message: string): T {
  if (result.error || result.data === null) throw new Error(message)
  return result.data
}

function requireSuccess(result: { error: unknown }, message: string) {
  if (result.error) throw new Error(message)
}

type SignedUpload = { endpoint: string; fields: Record<string, string> }
type AudioUpload = { attached: true } | (SignedUpload & { attached: false })

async function mediaRequest<T>(db: SupabaseClient, name: string, body: Record<string, unknown>): Promise<T> {
  const result = await db.functions.invoke<T>(name, { body })
  if (!result.error && result.data) return result.data
  const detail = await result.response?.json().catch(() => null)
  if (typeof detail?.error === 'string') throw new Error(detail.error)
  if (result.response?.status === 404) throw new Error('Deploy the Cloudinary function in Supabase to enable this upload.')
  throw new Error('Could not reach Cloudinary through Canta. Try again.')
}

async function uploadToCloudinary(upload: SignedUpload, file: File) {
  const form = new FormData()
  for (const [key, value] of Object.entries(upload.fields)) form.set(key, value)
  form.set('file', file)
  return fetch(upload.endpoint, { method: 'POST', body: form }).catch(() => null)
}

export async function readProfile(id: string): Promise<Profile | null> {
  const db = await getSupabaseClient()
  const { data, error } = await db.rpc('canta_my_workspace')
  if (error) throw new Error('Could not load your Canta profile. Check that the database migration has been applied.')
  return data?.id === id ? { name: data.display_name, role: data.role, roleId: data.role_id, groupId: data.group_id,
    isAdmin: data.is_admin === true, directory: { groups: data.groups, roles: data.roles } } : null
}

export function createStudyApi(db: SupabaseClient): StudyRepository {
  return {
    async listSongs(search, offset, limit, signal) {
      let query = db.from('canta_library_entries').select(songFields).eq('kind', 'song').order('title').order('id').range(offset, offset + limit)
      const term = searchPattern(search)
      if (term) query = query.ilike('title', `%${term}%`)
      const rows = requireData(await (signal ? query.abortSignal(signal) : query), 'Could not load the study library.')
      return pageOf(rows, limit)
    },
    async listLibrary(folderId, search, offset, limit, signal) {
      let query = db.from('canta_library_entries').select('id,kind,title,composer')
        .order('kind').order('title').order('id').range(offset, offset + limit)
      query = folderId ? query.eq('folder_id', folderId) : query.is('folder_id', null)
      const term = searchPattern(search)
      if (term) query = query.ilike('title', `%${term}%`)
      const rows = requireData(await (signal ? query.abortSignal(signal) : query).returns<LibraryEntry[]>(), 'Could not load this folder.')
      return pageOf(rows, limit)
    },
    async findFolder(id, signal) {
      const query = db.from('canta_study_folders').select('id,title,parent_id').eq('id', id)
      const { data, error } = await (signal ? query.abortSignal(signal) : query).maybeSingle()
      if (error) throw new Error('Could not load this folder.')
      return data ? studyFolder(data) : null
    },
    async listFolders(parentId, offset, limit, signal) {
      let query = db.from('canta_study_folders').select('id,title,parent_id').order('title').order('id').range(offset, offset + limit)
      query = parentId ? query.eq('parent_id', parentId) : query.is('parent_id', null)
      const rows = requireData(await (signal ? query.abortSignal(signal) : query).returns<FolderRow[]>(), 'Could not load folders.')
      return pageOf(rows.map(studyFolder), limit)
    },
    async libraryDetails(entry, signal) {
      const query = db.rpc('canta_library_entry_details', { p_kind: entry.kind, p_id: entry.id })
      const { data, error } = await (signal ? query.abortSignal(signal) : query).maybeSingle().overrideTypes<LibraryDetailsRow | null, { merge: false }>()
      if (error) throw new Error('Could not load the entry details.')
      return studyDetails(data)
    },
    async editLibrary(entry, edit) {
      const { error } = await db.rpc('canta_edit_library_entry', {
        p_kind: entry.kind, p_id: entry.id, p_action: edit.action,
        p_title: edit.action === 'rename' ? edit.title : null,
        p_folder_id: edit.action === 'move' ? edit.folderId : null,
      })
      if (error?.code === '23514') throw new Error('A folder cannot be moved into itself or its subfolders.')
      if (error?.code === 'P0002') throw new Error('This entry or destination is no longer available.')
      if (error?.code === '42501') throw new Error('Organizer access is required to edit study files.')
      requireSuccess({ error }, 'Could not change this entry. Try again.')
    },
    async findSong(id, signal) {
      const query = db.from('canta_library_entries').select(`${songFields},folder_id`).eq('kind', 'song').eq('id', id)
      const { data, error } = await (signal ? query.abortSignal(signal) : query).maybeSingle()
      if (error) throw new Error('Could not load this song.')
      return data ? { id: data.id, title: data.title, composer: data.composer, folderId: data.folder_id } : null
    },
    async listPosts(kind, offset, limit, signal) {
      const query = db.from('canta_priority_posts').select(
        `id,kind,title,message,created_at,pinned_at,color,songs:canta_priority_songs(song:canta_songs(${songFields}))`,
      ).eq('kind', kind).is('archived_at', null).order('pinned_at', { ascending: false, nullsFirst: false })
        .order('created_at', { ascending: false }).order('id').range(offset, offset + limit).returns<PostRow[]>()
      const rows = requireData(await (signal ? query.abortSignal(signal) : query), 'Could not load dashboard posts.')
      return pageOf(rows.map(({ created_at, pinned_at, songs, ...post }) => ({
        ...post, createdAt: created_at, pinnedAt: pinned_at, songs: songs.map(({ song }) => song),
      })), limit)
    },
    async postDetails(id, signal) {
      const query = db.rpc('canta_dashboard_post_details', { p_id: id })
      const { data, error } = await (signal ? query.abortSignal(signal) : query).maybeSingle().overrideTypes<PostDetailsRow | null, { merge: false }>()
      if (error) throw new Error('Could not load the post details.')
      return data ? { createdAt: data.created_at, creatorName: data.creator_name } : null
    },
    async editPost(id, { title, message, songs }) {
      const result = await db.rpc('canta_edit_priority_post', { p_id: id, p_title: title, p_message: message, p_song_ids: songs.map((song) => song.id) })
      if (result.error?.code === 'P0002') throw new Error('This post is no longer available.')
      requireSuccess(result, 'Could not save the post. Try again.')
    },
    async changePost(id, change) {
      const result = await db.rpc('canta_change_priority_post', {
        p_id: id, p_action: change.action, p_pinned: change.action === 'pin' ? change.pinned : null,
        p_color: change.action === 'color' ? change.color : null,
      })
      if (result.error?.code === 'P0002') throw new Error('This post is no longer available.')
      requireSuccess(result, 'Could not update the post. Try again.')
    },
    async archivePosts(kind) {
      requireSuccess(await db.rpc('canta_archive_dashboard_posts', { p_kind: kind }), 'Could not clear this feed. Try again.')
    },
    async listPractices(group, range, offset, limit, signal) {
      let query = db.from('canta_practice_sessions').select(`${practiceFields},songs:canta_practice_songs(song:canta_songs(title))`)
        .order('starts_at', { ascending: false }).order('id').range(offset, offset + limit)
      if (group) query = query.eq('group_id', group)
      if (range) query = query.gte('starts_at', range.start).lt('starts_at', range.end)
      const rows = requireData(await (signal ? query.abortSignal(signal) : query).returns<PracticeListRow[]>(), 'Could not load practice sessions.')
      return pageOf(rows.map((row) => ({ ...practiceSummary(row), songTitles: row.songs.map(({ song }) => song.title) })), limit)
    },
    async findPractice(id, group, signal) {
      if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) return null
      function detailsQuery(photoField: string) {
        let query = db.from('canta_practice_sessions').select(
          `${practiceFields}${photoField},songs:canta_practice_songs(song:canta_songs(${songFields})),attendance:canta_practice_attendees(count)`,
        ).eq('id', id)
        if (group) query = query.eq('group_id', group)
        return (signal ? query.abortSignal(signal) : query).maybeSingle().overrideTypes<SessionRow | null, { merge: false }>()
      }
      const result = await detailsQuery(',photo_path')
      const { data: row, error } = result.error?.code === '42703' ? await detailsQuery('') : result
      if (error) throw new Error('Could not load this practice.')
      return row ? {
        ...practiceSummary(row),
        songs: row.songs.map(({ song }) => song), attendeeCount: row.attendance[0]?.count ?? 0, photoPath: row.photo_path ?? null,
      } : null
    },
    async openPracticePhoto(id) {
      const { url } = await mediaRequest<{ url: string }>(db, photoFunction, { action: 'view', id })
      return url
    },
    async listAttendance(id, group, search, offset, limit, signal) {
      let query = db.from('canta_practice_attendees').select('singer_id,singer:canta_singers!inner(display_name)')
        .eq('session_id', id).eq('group_id', group).order('singer_id').range(offset, offset + limit)
      const term = searchPattern(search)
      if (term) query = query.ilike('singer.display_name', `%${term}%`)
      const rows = requireData(await (signal ? query.abortSignal(signal) : query).returns<AttendeeRow[]>(), 'Could not load the attendees.')
      return pageOf(rows.map(({ singer_id, singer }) => ({ id: String(singer_id), name: singer.display_name })), limit)
    },
    async listFiles(songId, signal) {
      const query = db.from('canta_song_files').select('id,kind,title,object_path,media_type,voice:canta_voice_parts(name)').eq('song_id', songId).order('title').order('id').returns<FileRow[]>()
      const rows = requireData(await (signal ? query.abortSignal(signal) : query), 'Could not load the files for this song.')
      return rows.map(({ object_path, media_type, voice, ...file }) => ({ ...file, path: object_path, mediaType: media_type, voice: voice?.name ?? null }))
    },
    async fileDetails(songId, fileId, signal) {
      const query = db.rpc('canta_study_file_details', { p_song_id: songId, p_file_id: fileId })
      const { data, error } = await (signal ? query.abortSignal(signal) : query).maybeSingle().overrideTypes<FileDetailsRow | null, { merge: false }>()
      if (error) throw new Error('Could not load the file details.')
      return data ? { title: data.title, createdAt: data.created_at, creatorName: data.creator_name, fileName: data.original_filename ?? null } : null
    },
    async editFile(songId, fileId, edit) {
      const { data: path, error } = await db.rpc('canta_edit_study_file', {
        p_song_id: songId, p_file_id: fileId, p_action: edit.action, p_title: edit.action === 'rename' ? edit.title : null,
      })
      if (error?.code === '42501') throw new Error('Organizer access is required to change study files.')
      if (error?.code === 'P0002') throw new Error('This file is no longer available.')
      requireSuccess({ error }, 'Could not change this file. Try again.')

      if (edit.action === 'delete' && typeof path === 'string') {
        if (path.startsWith(cloudinaryPrefix)) {
          await mediaRequest(db, audioFunction, { action: 'delete', songId, id: fileId })
          return
        }
        const { error: storageError } = await db.storage.from(bucket).remove([path])
        if (storageError) throw new Error('The file was removed from Study files. Select Delete again to retry removing the upload from storage.')
      }
    },
    async listVoices(signal) {
      const query = db.from('canta_voice_parts').select('name').order('name')
      return requireData(await (signal ? query.abortSignal(signal) : query), 'Could not load voice parts.').map(({ name }) => name)
    },
    async addFolder({ id, title, parentId }) {
      const result = await db.from('canta_study_folders').upsert({ id, title, parent_id: parentId }, { onConflict: 'id', ignoreDuplicates: true })
      requireSuccess(result, 'Could not create the folder. Try again.')
    },
    async addSong({ id, title, composer, folderId }) {
      const result = await db.from('canta_songs').upsert({ id, title, composer, folder_id: folderId }, { onConflict: 'id', ignoreDuplicates: true })
      requireSuccess(result, 'Could not create the song. Try again.')
    },
    async addFile({ id, songId, file, kind, title, voice }) {
      const { extension, contentType } = validateFile(file, kind)
      if (!isDocument(kind)) {
        const track = { id, songId, kind, title, voice, fileName: file.name, size: file.size }
        const upload = await mediaRequest<AudioUpload>(db, audioFunction, { action: 'begin', ...track })
        if (upload.attached) return
        const response = await uploadToCloudinary(upload, file)
        // A successful upload can outlive its response. Check before retrying with the same ID.
        try {
          await mediaRequest(db, audioFunction, { action: 'finish', ...track })
        } catch (error) {
          if (!response) throw new Error('Could not complete the audio upload. Check your connection and try again.')
          if (response.status === 413) throw new Error('Cloudinary rejected this file size. Check your account’s upload limit.')
          throw error
        }
        return
      }
      const path = `${songId}/${crypto.randomUUID()}.${extension}`
      const storage = db.storage.from(bucket)
      const uploaded = await storage.upload(path, file, { contentType, upsert: false })
      if (uploaded.error && contentType.startsWith('image/') && /mime|content.?type/i.test(uploaded.error.message)) {
        throw new Error('Enable JPEG, PNG, and WebP in the Canta Storage bucket before uploading images.')
      }
      if (uploaded.error) throw new Error('Could not upload the file. Check your connection and try again.')
      try {
        requireSuccess(await db.rpc('canta_attach_song_file', {
          p_song_id: songId, p_kind: kind, p_title: title, p_voice: voice,
          p_path: path, p_media_type: contentType, p_size: file.size, p_original_filename: file.name || null,
        }), 'Could not attach the file to this song. Try again.')
      } catch (error) {
        await storage.remove([path]).catch(() => undefined)
        throw error
      }
    },
    async openFile(file) {
      if (!file.path) throw new Error('This material is available as text.')
      if (file.path.startsWith(cloudinaryPrefix)) {
        const { url } = await mediaRequest<{ url: string }>(db, audioFunction, { action: 'play', id: file.id })
        return url
      }
      const { signedUrl } = requireData(await db.storage.from(bucket).createSignedUrl(file.path, 900), 'Could not open the file. Try again.')
      return signedUrl
    },
    async addLyrics({ id, songId, title, body, fileName }) {
      const result = await db.from('canta_song_files').upsert({
        id, song_id: songId, kind: 'lyrics', title, lyrics_body: body, original_filename: fileName,
      }, { onConflict: 'id', ignoreDuplicates: true })
      requireSuccess(result, 'Could not save the lyrics. Try again.')
    },
    async readLyrics(id, signal) {
      const query = db.from('canta_song_files').select('lyrics_body').eq('id', id).eq('kind', 'lyrics')
      const { data, error } = await (signal ? query.abortSignal(signal) : query).single()
      if (error || typeof data?.lyrics_body !== 'string') throw new Error('Could not open the lyrics.')
      return data.lyrics_body
    },
    async addPost(input) {
      requireSuccess(await db.rpc('canta_publish_post', {
        p_id: input.id, p_kind: input.kind, p_title: input.title, p_message: input.message, p_song_ids: input.songs.map(({ id }) => id),
      }), 'Could not publish the post. Try again.')
    },
    async addPractice(input) {
      const args = {
        p_id: input.id, p_group_id: input.groupId, p_starts_at: input.startsAt, p_ends_at: input.endsAt,
        p_venue: input.venue, p_song_ids: input.songs.map(({ id }) => id), p_attendees: input.attendees,
      }
      const message = 'Could not log practice. Confirm your group and practice details, then try again.'
      if (!input.photo) {
        requireSuccess(await db.rpc('canta_log_practice', args), message)
        return
      }

      const { file, id: photoId } = input.photo
      const { extension } = validatePracticePhoto(file)
      const photo = { id: input.id, group: input.groupId, photoId, extension, size: file.size }
      const upload = await mediaRequest<SignedUpload>(db, photoFunction, { action: 'begin', ...photo })
      const response = await uploadToCloudinary(upload, file)
      try {
        await mediaRequest(db, photoFunction, { action: 'finish', ...photo, practice: args })
      } catch (error) {
        if (!response) throw new Error('Could not complete the photo upload. Check your connection and try again.')
        if (response.status === 413) throw new Error('Cloudinary rejected this photo size. Choose a smaller image.')
        throw error
      }
    },
  }
}
