import { defaultVoices, pageOf, validateFile, validatePracticePhoto, type DashboardPost, type GroupId, type LibraryEntry, type Practice, type Song, type StudyFile, type StudyFolder, type StudyRepository } from './study'

type DemoData = {
  songs: (Song & { folderId?: string | null; createdAt?: string })[]
  folders: (StudyFolder & { createdAt?: string })[]
  priorities: (Omit<DashboardPost, 'kind' | 'pinnedAt' | 'color'> & Partial<Pick<DashboardPost, 'kind' | 'pinnedAt' | 'color'>> & { archivedAt?: string })[]
  practices: (Practice & { photoPath?: string })[]
  files: (Omit<StudyFile, 'mediaType'> & { songId: string; mediaType?: string | null; fileName?: string | null; lyricsBody?: string; createdAt?: string; removed?: boolean })[]
}

const storageKey = 'canta-demo-v1'
const aveVerum = { id: 'ave-verum-corpus', title: 'Ave Verum Corpus', composer: 'Wolfgang Amadeus Mozart' }
const ubiCaritas = { id: 'ubi-caritas', title: 'Ubi Caritas', composer: 'Gregorian chant' }
const donaNobis = { id: 'dona-nobis-pacem', title: 'Dona Nobis Pacem', composer: 'Traditional canon' }
const ifYeLove = { id: 'if-ye-love-me', title: 'If Ye Love Me', composer: 'Thomas Tallis' }

function sampleData(): DemoData {
  const day = 86_400_000
  const now = Date.now()
  return {
    songs: [aveVerum, ubiCaritas, donaNobis, ifYeLove],
    folders: [],
    priorities: [
      { id: 'blend', title: 'Listen for the blend', message: 'This week, spend time on Ave Verum Corpus. Learn your part first, then rehearse with the full choir in mind.', createdAt: new Date(now).toISOString(), songs: [aveVerum] },
      { id: 'phrasing', title: 'Breathe together', message: 'Review the phrase endings in Ubi Caritas and mark where the group should breathe.', createdAt: new Date(now - 3 * day).toISOString(), songs: [ubiCaritas] },
      { id: 'room', kind: 'announcement', title: 'Bring your marked scores', message: 'Bring a copy of your marked music to the next group rehearsal.', createdAt: new Date(now - day).toISOString(), songs: [] },
    ],
    practices: [
      { id: 'practice-central', groupId: 'central-east', startsAt: new Date(now - 2 * day).toISOString(), endsAt: new Date(now - 2 * day + 7_200_000).toISOString(), venue: 'Choir room', songs: [aveVerum, ubiCaritas], attendees: ['Mia Santos', 'Sam Rivera', 'Alex Reyes', 'Noah Cruz'] },
      { id: 'practice-north', groupId: 'north-west', startsAt: new Date(now - 4 * day).toISOString(), endsAt: new Date(now - 4 * day + 5_400_000).toISOString(), venue: 'Music hall', songs: [donaNobis], attendees: ['Jamie Flores', 'Eli Ramos', 'Lia Garcia'] },
      { id: 'practice-south', groupId: 'south', startsAt: new Date(now - 5 * day).toISOString(), endsAt: new Date(now - 5 * day + 3_600_000).toISOString(), venue: 'Community room', songs: [ifYeLove], attendees: ['Ari Mendoza', 'Isa Torres'] },
    ],
    files: [],
  }
}

function readDemo(): DemoData {
  const stored = localStorage.getItem(storageKey)
  if (stored) {
    try {
      const data = JSON.parse(stored) as DemoData
      return { ...data, folders: data.folders ?? [] }
    } catch { return sampleData() }
  }
  const data = sampleData()
  localStorage.setItem(storageKey, JSON.stringify(data))
  return data
}

function saveDemo(data: DemoData) {
  localStorage.setItem(storageKey, JSON.stringify(data))
}

function findDemoPractice(id: string, group: GroupId | null) {
  return readDemo().practices.find((entry) => entry.id === id && (!group || entry.groupId === group))
}

function nestedFolders(folders: StudyFolder[], id: string) {
  const children = new Map<string | null, string[]>()
  for (const folder of folders) {
    const siblings = children.get(folder.parentId)
    if (siblings) siblings.push(folder.id)
    else children.set(folder.parentId, [folder.id])
  }
  const included = new Set([id])
  for (const parent of included) for (const child of children.get(parent) ?? []) included.add(child)
  return included
}

function openFiles(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('canta-demo-files', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('files')
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(new Error('Could not open browser file storage.'))
  })
}

async function writeFile(key: string, file: Blob | null) {
  const db = await openFiles()
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction('files', 'readwrite')
      const store = transaction.objectStore('files')
      if (file) store.put(file, key)
      else store.delete(key)
      transaction.oncomplete = () => resolve()
      transaction.onabort = () => reject(new Error('Could not save this file in the browser.'))
    })
  } finally { db.close() }
}

async function readFile(key: string): Promise<Blob> {
  const db = await openFiles()
  try {
    return await new Promise((resolve, reject) => {
      const request = db.transaction('files').objectStore('files').get(key)
      request.onsuccess = () => request.result instanceof Blob ? resolve(request.result) : reject(new Error('This file is unavailable.'))
      request.onerror = () => reject(new Error('Could not read this file from the browser.'))
    })
  } finally { db.close() }
}

export const demoRepository: StudyRepository = {
  async listSongs(search, offset, limit) {
    const term = search.trim().toLocaleLowerCase()
    const songs = readDemo().songs.filter(({ title }) => title.toLocaleLowerCase().includes(term))
    songs.sort((a, b) => a.title.localeCompare(b.title))
    return pageOf(songs.slice(offset, offset + limit + 1), limit)
  },
  async listLibrary(folderId, search, offset, limit) {
    const { folders, songs } = readDemo()
    const term = search.trim().toLocaleLowerCase()
    const entries: LibraryEntry[] = [
      ...folders.filter(({ parentId }) => parentId === folderId).map(({ id, title }) => ({ id, title, composer: null, kind: 'folder' as const })),
      ...songs.filter((song) => (song.folderId ?? null) === folderId).map(({ id, title, composer }) => ({ id, title, composer, kind: 'song' as const })),
    ]
    const matching = entries.filter(({ title }) => title.toLocaleLowerCase().includes(term))
    matching.sort((a, b) => a.kind.localeCompare(b.kind) || a.title.localeCompare(b.title) || a.id.localeCompare(b.id))
    return pageOf(matching.slice(offset, offset + limit + 1), limit)
  },
  async findFolder(id) { return readDemo().folders.find((folder) => folder.id === id) ?? null },
  async listFolders(parentId, offset, limit) {
    const folders = readDemo().folders.filter((folder) => folder.parentId === parentId)
    folders.sort((a, b) => a.title.localeCompare(b.title) || a.id.localeCompare(b.id))
    return pageOf(folders.slice(offset, offset + limit + 1), limit)
  },
  async libraryDetails(entry) {
    const { folders, songs } = readDemo()
    const item = (entry.kind === 'folder' ? folders : songs).find(({ id }) => id === entry.id)
    return item ? { title: item.title, createdAt: item.createdAt ?? null, creatorName: item.createdAt ? 'Demo organizer' : null } : null
  },
  async editLibrary(entry, edit) {
    const data = readDemo()
    const items = entry.kind === 'folder' ? data.folders : data.songs
    const item = items.find(({ id }) => id === entry.id)
    if (!item) {
      if (edit.action === 'delete') return
      throw new Error('This entry is no longer available.')
    }

    if (edit.action === 'rename') {
      item.title = edit.title
      if (entry.kind === 'song') {
        for (const record of [...data.priorities, ...data.practices]) {
          record.songs = record.songs.map((song) => song.id === entry.id ? { ...song, title: edit.title } : song)
        }
      }
    } else if (edit.action === 'move') {
      const destination = edit.folderId
      if (destination && !data.folders.some(({ id }) => id === destination)) throw new Error('This destination is no longer available.')
      if ('parentId' in item) {
        if (destination && nestedFolders(data.folders, entry.id).has(destination)) throw new Error('A folder cannot be moved into itself or its subfolders.')
        item.parentId = destination
      } else item.folderId = destination
    } else {
      const folders = entry.kind === 'folder' ? nestedFolders(data.folders, entry.id) : new Set<string>()
      const removedSongs = new Set(data.songs.filter(({ id, folderId }) => (
        entry.kind === 'song' ? id === entry.id : folderId && folders.has(folderId)
      )).map(({ id }) => id))
      data.folders = data.folders.filter(({ id }) => !folders.has(id))
      data.songs = data.songs.filter(({ id }) => !removedSongs.has(id))
      data.files = data.files.filter(({ songId }) => !removedSongs.has(songId))
    }
    saveDemo(data)
  },
  async findSong(id) {
    const song = readDemo().songs.find((item) => item.id === id)
    return song ? { ...song, folderId: song.folderId ?? null } : null
  },
  async listPosts(kind, offset, limit) {
    const posts = readDemo().priorities.filter((post) => !post.archivedAt && (post.kind ?? 'priority') === kind)
    posts.sort((a, b) => (b.pinnedAt ?? '').localeCompare(a.pinnedAt ?? '') || b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id))
    return pageOf(posts.slice(offset, offset + limit + 1).map((post) => ({ ...post, kind, pinnedAt: post.pinnedAt ?? null, color: post.color ?? 'default' })), limit)
  },
  async postDetails(id) {
    const post = readDemo().priorities.find((entry) => entry.id === id && !entry.archivedAt)
    return post ? { createdAt: post.createdAt, creatorName: 'Demo organizer' } : null
  },
  async editPost(id, content) {
    const data = readDemo()
    const post = data.priorities.find((entry) => entry.id === id && !entry.archivedAt)
    if (!post) throw new Error('This post is no longer available.')
    Object.assign(post, content)
    saveDemo(data)
  },
  async changePost(id, change) {
    const data = readDemo()
    const post = data.priorities.find((entry) => entry.id === id && !entry.archivedAt)
    if (!post) {
      if (change.action === 'archive') return
      throw new Error('This post is no longer available.')
    }
    if (change.action === 'pin') post.pinnedAt = change.pinned ? post.pinnedAt ?? new Date().toISOString() : null
    else if (change.action === 'color') post.color = change.color
    else post.archivedAt = new Date().toISOString()
    saveDemo(data)
  },
  async archivePosts(kind) {
    const data = readDemo()
    const archivedAt = new Date().toISOString()
    for (const post of data.priorities) {
      if ((post.kind ?? 'priority') === kind) post.archivedAt ??= archivedAt
    }
    saveDemo(data)
  },
  async listPractices(group, range, offset, limit) {
    const practices = readDemo().practices.filter((practice) => (
      (!group || practice.groupId === group) && (!range || (practice.startsAt >= range.start && practice.startsAt < range.end))
    ))
    practices.sort((a, b) => b.startsAt.localeCompare(a.startsAt) || a.id.localeCompare(b.id))
    return pageOf(practices.slice(offset, offset + limit + 1).map(({ id, groupId, startsAt, endsAt, venue, songs }) => (
      { id, groupId, startsAt, endsAt, venue, songTitles: songs.map(({ title }) => title) }
    )), limit)
  },
  async findPractice(id, group) {
    const entry = findDemoPractice(id, group)
    if (!entry) return null
    const { attendees, photoPath, ...practice } = entry
    return { ...practice, attendeeCount: attendees.length, photoPath: photoPath ?? null }
  },
  async openPracticePhoto(id, path) {
    if (findDemoPractice(id, null)?.photoPath !== path) throw new Error('This practice photo is unavailable.')
    return URL.createObjectURL(await readFile(path))
  },
  async listAttendance(id, group, search, offset, limit) {
    const term = search.trim().toLocaleLowerCase()
    const names = findDemoPractice(id, group)?.attendees.filter((name) => name.toLocaleLowerCase().includes(term)) ?? []
    return pageOf(names.slice(offset, offset + limit + 1).map((name) => ({ id: name, name })), limit)
  },
  async listFiles(songId) {
    return readDemo().files.filter((file) => file.songId === songId && !file.removed).map(({ id, kind, title, path, voice, mediaType }) => (
      { id, kind, title, path, voice, mediaType: mediaType ?? null }
    ))
  },
  async fileDetails(songId, fileId) {
    const file = readDemo().files.find(({ id, songId: owner, removed }) => id === fileId && owner === songId && !removed)
    return file ? { title: file.title, fileName: file.fileName ?? null, createdAt: file.createdAt ?? null, creatorName: file.createdAt ? 'Demo organizer' : null } : null
  },
  async editFile(songId, fileId, edit) {
    const data = readDemo()
    const file = data.files.find(({ id, songId: owner }) => id === fileId && owner === songId)
    if (edit.action === 'rename') {
      if (!file || file.removed) throw new Error('This file is no longer available.')
      file.title = edit.title
      saveDemo(data)
    } else if (file) {
      file.removed = true
      saveDemo(data)
      if (file.path) await writeFile(file.path, null)
    }
  },
  async listVoices() {
    const voices = readDemo().files.flatMap(({ voice, removed }) => voice && !removed ? [voice] : [])
    return [...new Map([...defaultVoices, ...voices].map((name) => [name.toLowerCase(), name])).values()]
  },
  async addFolder(folder) {
    const data = readDemo()
    if (!data.folders.some(({ id }) => id === folder.id)) saveDemo({ ...data, folders: [...data.folders, { ...folder, createdAt: new Date().toISOString() }] })
  },
  async addSong(song) {
    const data = readDemo()
    if (!data.songs.some(({ id }) => id === song.id)) saveDemo({ ...data, songs: [...data.songs, { ...song, createdAt: new Date().toISOString() }] })
  },
  async addFile({ songId, kind, title, voice, file }) {
    const { contentType } = validateFile(file, kind)
    const id = crypto.randomUUID()
    await writeFile(id, file.slice(0, file.size, contentType))
    const data = readDemo()
    saveDemo({ ...data, files: [...data.files, { id, songId, kind, title, voice, path: id, mediaType: contentType, fileName: file.name, createdAt: new Date().toISOString() }] })
  },
  async addLyrics({ id, songId, title, body, fileName }) {
    const data = readDemo()
    if (!data.files.some((file) => file.id === id)) {
      saveDemo({ ...data, files: [...data.files, { id, songId, title, kind: 'lyrics', voice: null, path: null, fileName, lyricsBody: body, createdAt: new Date().toISOString() }] })
    }
  },
  async readLyrics(id) {
    const body = readDemo().files.find((file) => file.id === id && !file.removed)?.lyricsBody
    if (body === undefined) throw new Error('Could not open the lyrics.')
    return body
  },
  async openFile(file) {
    if (!file.path) throw new Error('This material is available as text.')
    return URL.createObjectURL(await readFile(file.path))
  },
  async addPost(post) {
    const data = readDemo()
    if (!data.priorities.some(({ id }) => id === post.id)) {
      saveDemo({ ...data, priorities: [{ ...post, createdAt: new Date().toISOString() }, ...data.priorities] })
    }
  },
  async addPractice({ photo, ...practice }) {
    let data = readDemo()
    if (data.practices.some(({ id }) => id === practice.id)) return
    const photoPath = photo ? `practice-photos/${practice.id}/${photo.id}` : undefined
    if (photo && photoPath) {
      const { contentType } = validatePracticePhoto(photo.file)
      await writeFile(photoPath, photo.file.slice(0, photo.file.size, contentType))
      data = readDemo()
      const existing = data.practices.find(({ id }) => id === practice.id)
      if (existing) {
        if (existing.photoPath !== photoPath) await writeFile(photoPath, null)
        return
      }
    }
    try {
      saveDemo({ ...data, practices: [{ ...practice, photoPath }, ...data.practices] })
    } catch (error) {
      if (photoPath) await writeFile(photoPath, null).catch(() => undefined)
      throw error
    }
  },
}
