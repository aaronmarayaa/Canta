import { useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronRight, Folder, Music2, Plus, Search, X } from 'lucide-react'
import type { Song, StudyRepository } from '@/lib/study'
import { infinitePageSize, useDebounced, useInfiniteLoad, useLoad } from '@/lib/use-load'
import { Button } from './ui/button'
import { EmptyState, InfiniteFooter, LoadState, Modal } from './workspace'

const maxSongs = 40
type SongSelection = { selected: Song[]; onChange: (songs: Song[]) => void }
type Directory = { id: string; title: string }

export function SongPicker({ repository, selected, onChange, required }: SongSelection & { repository: StudyRepository; required?: boolean }) {
  const id = useId()
  const [input, setInput] = useState('')
  const search = useDebounced(input.trim())
  const suggestions = useLoad(search, (signal) => search
    ? repository.listSongs(search, 0, 8, signal)
    : Promise.resolve({ items: [], hasMore: false }))
  const items = suggestions.result.status === 'ready'
    ? suggestions.result.data.items.filter(({ id: songId }) => !selected.some((song) => song.id === songId)) : []

  return (
    <div className="song-picker">
      <label htmlFor={id}>Songs {required ? '' : '(optional)'}</label>
      <div className="search-field"><Search size={17} /><input id={id} value={input} maxLength={120} autoComplete="off" placeholder="Type a song title" disabled={selected.length >= maxSongs} onChange={(event) => setInput(event.target.value)} /></div>
      {input.trim() && (
        <div className="suggestions" aria-label="Song suggestions">
          {search !== input.trim() || suggestions.result.status === 'loading' ? <p role="status">Searching…</p> :
            suggestions.result.status === 'error' ? <p>Could not load suggestions. <button type="button" className="text-link" onClick={suggestions.retry}>Retry</button></p> :
            items.length ? <ul>{items.map((song) => (
              <li key={song.id}><button type="button" onClick={() => { onChange([...selected, song]); setInput('') }}><Music2 size={15} /><span>{song.title}</span><Plus size={16} /></button></li>
            ))}</ul> : <p role="status">No matching songs in the study library.</p>}
        </div>
      )}
      <SelectedSongs selected={selected} onChange={onChange} />
    </div>
  )
}

export function SongDirectoryPicker({ repository, selected, onChange }: SongSelection & { repository: StudyRepository }) {
  const label = useId()
  const [browsing, setBrowsing] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const wasBrowsing = useRef(false)

  useLayoutEffect(() => {
    if (!browsing && wasBrowsing.current) trigger.current?.focus({ preventScroll: true })
    wasBrowsing.current = browsing
  }, [browsing])

  return <div role="group" aria-labelledby={label}>
    <div className="song-directory-heading">
      <span id={label}>Songs</span>
      <Button ref={trigger} type="button" variant="outline" size="icon" className="library-icon-button" aria-label="Add songs" title="Add songs"
        aria-haspopup="dialog" onClick={() => setBrowsing(true)}><Plus className="size-5" aria-hidden="true" /></Button>
    </div>
    <SelectedSongs selected={selected} onChange={onChange} />
    {browsing && createPortal(<SongDirectoryDialog repository={repository} initialSongs={selected} onClose={() => setBrowsing(false)} onDone={(songs) => {
      onChange(songs)
      setBrowsing(false)
    }} />, document.body)}
  </div>
}

function SongDirectoryDialog({ repository, initialSongs, onClose, onDone }: {
  repository: StudyRepository; initialSongs: Song[]; onClose: () => void; onDone: (songs: Song[]) => void
}) {
  const [selected, setSelected] = useState(initialSongs)
  const [path, setPath] = useState<Directory[]>([])
  const breadcrumb = useRef<HTMLElement>(null)
  const folderId = path.at(-1)?.id ?? null
  const trail = [{ id: null, title: 'Study files' }, ...path]

  function openPath(next: Directory[]) {
    setPath(next)
    breadcrumb.current?.focus({ preventScroll: true })
  }

  return <Modal title="Select songs" onClose={onClose}>
    <div className="dialog-form">
      <div className="song-directory-browser">
        <nav className="song-directory-path" aria-label="Song folder path" ref={breadcrumb} tabIndex={-1}>
          <ol>{trail.map(({ id, title }, index) => <li key={id ?? 'root'}>
            {index > 0 && <span aria-hidden="true">/</span>}
            {index === path.length ? <span aria-current="location">{title}</span> :
              <button type="button" className="text-link" onClick={() => openPath(path.slice(0, index))}>{title}</button>}
          </li>)}</ol>
        </nav>
        <SongDirectoryContents key={folderId ?? 'root'} repository={repository} folderId={folderId} selected={selected} onChange={setSelected}
          onOpen={(folder) => openPath([...path, folder])} />
      </div>
      <SelectedSongs selected={selected} onChange={setSelected} />
      <footer className="form-actions">
        <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
        <Button type="button" onClick={() => onDone(selected)}>Done</Button>
      </footer>
    </div>
  </Modal>
}

function SongDirectoryContents({ repository, folderId, selected, onChange, onOpen }: SongSelection & {
  repository: StudyRepository; folderId: string | null; onOpen: (folder: Directory) => void
}) {
  const scrollRoot = useRef<HTMLDivElement>(null)
  const list = useInfiniteLoad((offset, signal) => repository.listLibrary(folderId, '', offset, infinitePageSize, signal))
  const selectedIds = new Set(selected.map(({ id }) => id))

  if (!list.items.length) {
    if (list.pending || list.failed) return <LoadState failed={list.failed} retry={list.retry} loading="Loading folders and songs…" />
    return <EmptyState title="No folders or songs here yet." />
  }

  return <div ref={scrollRoot} className="song-directory-scroll" role="region" aria-label="Folders and songs" tabIndex={0}>
    <ul>{list.items.map(({ id, title, kind, composer }) => <li key={`${kind}:${id}`}>
      {kind === 'folder' ? <button type="button" className="song-directory-entry" onClick={() => onOpen({ id, title })}>
        <span className="directory-entry-icon" data-entry-kind="folder"><Folder size={16} aria-hidden="true" /></span><span>{title}</span><ChevronRight size={16} aria-hidden="true" />
      </button> : <button type="button" className="song-directory-entry" aria-pressed={selectedIds.has(id)}
        disabled={!selectedIds.has(id) && selected.length >= maxSongs} onClick={() => {
          onChange(selectedIds.has(id) ? selected.filter((song) => song.id !== id) : [...selected, { id, title, composer }])
        }}>
        <span className="directory-entry-icon" data-entry-kind="song"><Music2 size={16} aria-hidden="true" /></span><span>{title}</span>
        {selectedIds.has(id) ? <Check size={16} aria-hidden="true" /> : <Plus size={16} aria-hidden="true" />}
      </button>}
    </li>)}</ul>
    <InfiniteFooter {...list} scrollRoot={scrollRoot} label="entries" />
  </div>
}

function SelectedSongs({ selected, onChange }: SongSelection) {
  return <>
    {selected.length >= maxSongs && <p className="muted mt-1 text-sm">Up to {maxSongs} songs can be selected.</p>}
    {selected.length > 0 && <ul className="selected-songs" aria-label="Selected songs">{selected.map((song) => (
      <li key={song.id}>{song.title}<Button size="icon-sm" variant="ghost" type="button" aria-label={`Remove ${song.title}`} onClick={() => onChange(selected.filter((item) => item.id !== song.id))}><X /></Button></li>
    ))}</ul>}
  </>
}
