import { Zip, ZipPassThrough } from 'fflate'
import type { LibraryEntry, StudyFile, StudyRepository } from './study'

const extensions: Record<string, string> = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp',
  'application/pdf': 'pdf', 'audio/mpeg': 'mp3', 'audio/wav': 'wav', 'audio/mp4': 'm4a',
  'audio/aac': 'aac', 'audio/ogg': 'ogg', 'audio/flac': 'flac',
}

function safeName(title: string) {
  const name = title.replaceAll(/[/\\:*?"<>|\p{Cc}]/gu, '_').trim().replace(/[. ]+$/, '') || 'Untitled'
  return /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name) ? `_${name}` : name
}

async function readMaterial(repository: StudyRepository, file: StudyFile) {
  if (!file.path) return new Blob([await repository.readLyrics(file.id)], { type: 'text/plain' })
  const url = await repository.openFile(file)
  try {
    const response = await fetch(url)
    if (!response.ok) throw new Error(`Could not download “${file.title}”. Try again.`)
    return await response.blob()
  } finally {
    if (url.startsWith('blob:')) URL.revokeObjectURL(url)
  }
}

export async function downloadLibraryEntry(repository: StudyRepository, root: LibraryEntry) {
  const parts: BlobPart[] = []
  const names = new Set<string>()
  const folders = new Set<string>()
  let size = 0
  let entries = 0
  const zip = new Zip((error, chunk) => {
    if (error) throw error
    size += chunk.length
    if (size >= 0xffffffff) throw new Error('This is too large for one ZIP. Download smaller folders or individual songs.')
    const bytes = new Uint8Array(chunk.length)
    bytes.set(chunk)
    parts.push(bytes)
  })

  function pathFor(parent: string, name: string, extension = '') {
    let path = `${parent}${name}${extension}`
    for (let index = 2; names.has(path.toLowerCase()); index++) path = `${parent}${name} (${index})${extension}`
    names.add(path.toLowerCase())
    return path
  }

  function add(path: string, bytes: Uint8Array) {
    if (++entries >= 0xffff) throw new Error('This ZIP has too many items. Download smaller folders or individual songs.')
    const file = new ZipPassThrough(path)
    zip.add(file)
    file.push(bytes, true)
  }

  async function addEntry(entry: LibraryEntry, parent: string) {
    const directory = `${pathFor(parent, safeName(entry.title))}/`
    add(directory, new Uint8Array())

    if (entry.kind === 'song') {
      for (const file of await repository.listFiles(entry.id)) {
        const blob = await readMaterial(repository, file)
        const extension = !file.path ? 'txt' : extensions[blob.type] ?? file.path.match(/\.([a-z0-9]+)$/i)?.[1]
        const path = pathFor(directory, safeName(file.title), extension ? `.${extension}` : '')
        add(path, new Uint8Array(await blob.arrayBuffer()))
      }
      return
    }

    if (folders.has(entry.id)) throw new Error('A folder appeared twice while preparing this ZIP. Try again.')
    folders.add(entry.id)
    for (let offset = 0; ; ) {
      const page = await repository.listLibrary(entry.id, '', offset, 50)
      for (const child of page.items) await addEntry(child, directory)
      if (!page.hasMore) break
      offset += page.items.length
    }
  }

  try {
    await addEntry(root, '')
    zip.end()
  } catch (error) {
    zip.terminate()
    throw error
  }

  const url = URL.createObjectURL(new Blob(parts, { type: 'application/zip' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `${safeName(root.title)}.zip`
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
