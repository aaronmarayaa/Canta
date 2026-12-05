export const groups = [
  { id: 'central-east', name: 'Central / East' },
  { id: 'north-west', name: 'North / West' },
  { id: 'south', name: 'South' },
] as const

export type GroupId = string
export type AccessLevel = 'organizer' | 'member'
export type ChoirGroup = { id: GroupId; name: string }
export type ChoirRole = { id: string; name: string; access_level: AccessLevel }
export type ChoirDirectory = { groups: ChoirGroup[]; roles: ChoirRole[] }
export type Profile = { name: string; role: AccessLevel; groupId: GroupId | null; isAdmin?: boolean; roleId?: string; directory?: ChoirDirectory }
export type Song = { id: string; title: string; composer: string | null }
export type LibrarySong = Song & { folderId: string | null }
export type StudyFolder = { id: string; title: string; parentId: string | null }
export type LibraryEntry = Song & { kind: 'folder' | 'song' }
export type LibraryDetails = { title: string; createdAt: string | null; creatorName: string | null; fileName?: string | null }
export type LibraryEdit = { action: 'rename'; title: string } | { action: 'move'; folderId: string | null } | { action: 'delete' }
export type PostKind = 'priority' | 'announcement'
export const postColors = ['default', 'green', 'blue', 'yellow', 'pink'] as const
export type PostColor = (typeof postColors)[number]
export type PostContent = { title: string | null; message: string | null; songs: Song[] }
export type DashboardPost = PostContent & { id: string; kind: PostKind; createdAt: string; pinnedAt: string | null; color: PostColor }
export type PostChange = { action: 'pin'; pinned: boolean } | { action: 'color'; color: PostColor } | { action: 'archive' }
export type PostDetails = { createdAt: string; creatorName: string | null }
type PracticeBase = {
  id: string
  groupId: GroupId
  startsAt: string
  endsAt: string
  venue: string
}
export type PracticeSummary = PracticeBase & { songTitles: string[] }
export type Practice = PracticeBase & { songs: Song[]; attendees: string[] }
export type PracticeDetails = PracticeBase & { songs: Song[]; attendeeCount: number; photoPath: string | null }
export type PracticePhoto = { id: string; file: File }
export type Attendee = { id: string; name: string }
export type DateRange = { start: string; end: string }
export type FileKind = 'score' | 'lyrics' | 'voice_track' | 'minus_one' | 'choir_demo' | 'instrumental'
export type StudySection = 'score' | 'lyrics' | 'voices' | 'audios'
export type StudyFile = { id: string; kind: FileKind; title: string; voice: string | null; path: string | null; mediaType: string | null }
export type StudyFileEdit = Extract<LibraryEdit, { action: 'rename' | 'delete' }>
export type Page<T> = { items: T[]; hasMore: boolean }

export interface StudyRepository {
  listSongs(search: string, offset: number, limit: number, signal?: AbortSignal): Promise<Page<Song>>
  listLibrary(folderId: string | null, search: string, offset: number, limit: number, signal?: AbortSignal): Promise<Page<LibraryEntry>>
  listFolders(parentId: string | null, offset: number, limit: number, signal?: AbortSignal): Promise<Page<StudyFolder>>
  libraryDetails(entry: LibraryEntry, signal?: AbortSignal): Promise<LibraryDetails | null>
  editLibrary(entry: LibraryEntry, edit: LibraryEdit): Promise<void>
  findFolder(id: string, signal?: AbortSignal): Promise<StudyFolder | null>
  findSong(id: string, signal?: AbortSignal): Promise<LibrarySong | null>
  listPosts(kind: PostKind, offset: number, limit: number, signal?: AbortSignal): Promise<Page<DashboardPost>>
  postDetails(id: string, signal?: AbortSignal): Promise<PostDetails | null>
  editPost(id: string, content: PostContent): Promise<void>
  changePost(id: string, change: PostChange): Promise<void>
  archivePosts(kind: PostKind): Promise<void>
  listPractices(group: GroupId | null, range: DateRange | null, offset: number, limit: number, signal?: AbortSignal): Promise<Page<PracticeSummary>>
  findPractice(id: string, group: GroupId | null, signal?: AbortSignal): Promise<PracticeDetails | null>
  openPracticePhoto(id: string, path: string): Promise<string>
  listAttendance(id: string, group: GroupId, search: string, offset: number, limit: number, signal?: AbortSignal): Promise<Page<Attendee>>
  listFiles(songId: string, signal?: AbortSignal): Promise<StudyFile[]>
  fileDetails(songId: string, fileId: string, signal?: AbortSignal): Promise<LibraryDetails | null>
  editFile(songId: string, fileId: string, edit: StudyFileEdit): Promise<void>
  listVoices(signal?: AbortSignal): Promise<string[]>
  addFolder(input: StudyFolder): Promise<void>
  addSong(input: LibrarySong): Promise<void>
  addFile(input: { id: string; songId: string; file: File; kind: FileKind; title: string; voice: string | null }): Promise<void>
  addLyrics(input: { id: string; songId: string; title: string; body: string; fileName: string | null }): Promise<void>
  readLyrics(id: string, signal?: AbortSignal): Promise<string>
  openFile(file: StudyFile): Promise<string>
  addPost(input: PostContent & { id: string; kind: PostKind }): Promise<void>
  addPractice(input: Practice & { photo?: PracticePhoto }): Promise<void>
}

export const fileKinds: Record<FileKind, string> = {
  score: 'Music sheet',
  lyrics: 'Lyrics',
  voice_track: 'Voice track',
  minus_one: 'Minus one',
  choir_demo: 'Full choir demo',
  instrumental: 'Instrumental',
}

export const studySections: Record<StudySection, string> = { score: fileKinds.score, lyrics: fileKinds.lyrics, voices: 'Voices', audios: 'Audios' }
export const audioKinds = ['minus_one', 'choir_demo', 'instrumental'] as const

const extensions: Record<string, string> = {
  pdf: 'application/pdf',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  ogg: 'audio/ogg',
  flac: 'audio/flac',
}

export const uploadLimit = 25 * 1024 * 1024
export const audioUploadLimit = 100_000_000
const practicePhotoLimit = 5 * 1024 * 1024
export const lyricsLimit = 40_000
export const studyTimeZone = 'Asia/Manila'
export const defaultVoices = ['Soprano', 'Alto', 'Tenor', 'Bass']

export function isDocument(kind: FileKind) {
  return kind === 'score' || kind === 'lyrics'
}

export function validateFile(file: File, kind: FileKind) {
  const extension = file.name.split('.').pop()?.toLowerCase() ?? ''
  const contentType = extensions[extension]
  const limit = isDocument(kind) ? uploadLimit : audioUploadLimit
  if (file.size <= 0 || file.size > limit) throw new Error(`Choose a file between 1 byte and ${isDocument(kind) ? 25 : 100} MB.`)
  if (!contentType || (isDocument(kind) ? !(contentType === 'application/pdf' || contentType.startsWith('image/')) : !contentType.startsWith('audio/'))) {
    throw new Error(isDocument(kind) ? 'Choose a PDF, JPEG, PNG, or WebP file.' : 'Choose a supported audio file.')
  }
  const acceptedMime = [contentType, 'application/octet-stream']
  if (extension === 'wav') acceptedMime.push('audio/x-wav', 'audio/wave')
  if (extension === 'm4a') acceptedMime.push('audio/x-m4a', 'video/mp4')
  if (extension === 'flac') acceptedMime.push('audio/x-flac')
  if (extension === 'ogg') acceptedMime.push('application/ogg')
  if (file.type && !acceptedMime.includes(file.type)) throw new Error('The file type does not match its extension.')
  return { extension, contentType }
}

export function validatePracticePhoto(file: File) {
  const extension = file.name.split('.').pop()?.toLowerCase() ?? ''
  const contentType = extensions[extension]
  if (!contentType?.startsWith('image/') || (file.type && file.type !== contentType && file.type !== 'application/octet-stream')) {
    throw new Error('Choose a JPEG, PNG, or WebP photo.')
  }
  if (file.size <= 0 || file.size > practicePhotoLimit) throw new Error('Choose a photo up to 5 MB.')
  return { extension, contentType }
}

export function groupName(groupId: GroupId | null, choices: readonly ChoirGroup[] = groups) {
  return groupId === null ? 'All groups' : choices.find(group => group.id === groupId)?.name ?? 'Unknown group'
}

export function formatDate(date: string | Date, options?: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat('en-PH', {
    timeZone: studyTimeZone,
    ...(options ?? { month: 'short', day: 'numeric', year: 'numeric' }),
  }).format(new Date(date))
}

export function practiceTime(item: PracticeBase) {
  const options: Intl.DateTimeFormatOptions = { hour: 'numeric', minute: '2-digit' }
  return `${formatDate(item.startsAt, options)} – ${formatDate(item.endsAt, options)}`
}

export function practiceLength(item: PracticeBase) {
  const minutes = Math.round((Date.parse(item.endsAt) - Date.parse(item.startsAt)) / 60_000)
  const hours = Math.floor(minutes / 60)
  return [hours ? `${hours} hr` : '', minutes % 60 ? `${minutes % 60} min` : ''].filter(Boolean).join(' ')
}

const dayMilliseconds = 86_400_000

export function manilaDay(daysFromToday = 0) {
  return new Date(Date.now() + 8 * 3_600_000 + daysFromToday * dayMilliseconds).toISOString().slice(0, 10)
}

export function manilaDayRange(date: string): DateRange | null {
  const start = new Date(`${date}T00:00:00+08:00`)
  if (Number.isNaN(start.getTime())) return null
  const end = new Date(start.getTime() + dayMilliseconds)
  return { start: start.toISOString(), end: end.toISOString() }
}

export function pageOf<T>(items: T[], limit: number): Page<T> {
  return { items: items.slice(0, limit), hasMore: items.length > limit }
}

export function errorText(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback
}
