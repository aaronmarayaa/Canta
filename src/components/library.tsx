import { useEffect, useRef, useState, type ReactNode } from 'react'
import { AlignLeft, ArrowLeft, ArrowRight, AudioLines, FilePlus, FileText, Folder, FolderPlus, Headphones, LayoutGrid, List, Music2, Plus, Search } from 'lucide-react'
import { useAudioPlayer } from '@/lib/audio-player'
import { fileKinds, isDocument, studySections, type LibraryEntry, type Song, type StudyFile, type StudyFolder, type StudyRepository, type StudySection } from '@/lib/study'
import { infinitePageSize, useDebounced, useInfiniteLoad, useLoad } from '@/lib/use-load'
import { useSave } from '@/lib/use-save'
import { RecordingPreview } from './audio-player'
import { FileForm, FolderForm, SongForm } from './forms'
import { EntryMenu, FileGroupMenu, FileMenu, LibraryEntryDialog, StudyFileDialog, type EntryAction, type EntryDialog, type FileAction } from './library-actions'
import { Button } from './ui/button'
import { EmptyState, InfiniteFooter, LoadState, Modal, type WorkspaceProps } from './workspace'

const sections = [
  { id: 'score', icon: FileText },
  { id: 'lyrics', icon: AlignLeft },
  { id: 'voices', icon: Headphones },
  { id: 'audios', icon: AudioLines },
] as const

function sectionFor(file: StudyFile): StudySection {
  if (file.kind === 'score' || file.kind === 'lyrics') return file.kind
  return file.kind === 'voice_track' ? 'voices' : 'audios'
}

function folderHref(id: string | null) {
  return id ? `#study-files?folder=${encodeURIComponent(id)}` : '#study-files'
}

function songHref(id: string, fileId?: string) {
  const song = `#study-files?piece=${encodeURIComponent(id)}`
  return fileId ? `${song}&file=${encodeURIComponent(fileId)}` : song
}

function copyStudyLink(href: string) {
  return navigator.clipboard?.writeText(href).then(() => true, () => false) ?? Promise.resolve(false)
}

async function loadFolderPath(repository: StudyRepository, parentId: string | null, signal: AbortSignal) {
  const path: StudyFolder[] = []
  const visited = new Set<string>()
  let id = parentId

  while (id) {
    signal.throwIfAborted()
    if (visited.has(id)) throw new Error('Could not load the folder path.')
    visited.add(id)
    const folder = await repository.findFolder(id, signal)
    if (!folder) throw new Error('Could not load the folder path.')
    path.push(folder)
    id = folder.parentId
  }

  return path.reverse()
}

function LibraryBreadcrumb({ repository, parentId, title }: { repository: StudyRepository; parentId: string | null; title: string }) {
  const path = useLoad(parentId ?? 'root', (signal) => loadFolderPath(repository, parentId, signal))

  return <nav className="library-breadcrumb" aria-label="Study files path">
    <ol role="list">
      <li><a href={folderHref(null)}>Study files</a></li>
      {path.result.status === 'ready' ? path.result.data.map((folder) => (
        <li key={folder.id}><a href={folderHref(folder.id)}>{folder.title}</a></li>
      )) : parentId && <li>{path.result.status === 'error' ? (
        <button type="button" onClick={path.retry}>Retry folder path</button>
      ) : <span role="status" aria-label="Loading parent folders">…</span>}</li>}
      <li><span aria-current="page">{title}</span></li>
    </ol>
  </nav>
}

type LibraryView = 'list' | 'grid'

export default function Library(props: WorkspaceProps & { piece: string | null; folderId: string | null; fileId: string | null }) {
  const [view, setView] = useState<LibraryView>('list')
  if (props.piece) return <SongDetail key={props.piece} {...props} id={props.piece} />
  return <FolderContents key={props.folderId ?? 'root'} {...props} view={view} onView={setView} />
}

function FolderContents({ repository, profile, revision, onChange, folderId, view, onView }: WorkspaceProps & {
  folderId: string | null; view: LibraryView; onView: (view: LibraryView) => void
}) {
  const [search, setSearch] = useState('')
  const [adding, setAdding] = useState<'folder' | 'song' | null>(null)
  const [selection, setSelection] = useState<EntryDialog | null>(null)
  const [notice, setNotice] = useState('')
  const download = useSave(() => setNotice('Download ready.'))
  const term = useDebounced(search.trim())
  const resource = useLoad(folderId ?? 'root', (signal) => folderId ? repository.findFolder(folderId, signal) : Promise.resolve(null))
  const organizer = profile.role === 'organizer'
  if (folderId && resource.result.status !== 'ready') {
    return <section className="surface"><LoadState failed={resource.result.status === 'error'} retry={resource.retry} loading="Loading folder…" /></section>
  }
  const folder = resource.result.status === 'ready' ? resource.result.data : null
  if (folderId && !folder) return <section className="surface"><EmptyState title="This folder could not be found.">
    <a href="#study-files" className="inline-link">All study files</a>
  </EmptyState></section>

  function openCreated(id: string, kind: 'folder' | 'song') {
    setAdding(null)
    onChange()
    window.location.hash = kind === 'folder' ? folderHref(id) : songHref(id)
  }

  function selectAction(action: EntryAction, entry: LibraryEntry, href: string) {
    if (action === 'download') {
      setNotice('')
      void download.run(async () => {
        const { downloadLibraryEntry } = await import('@/lib/library-download')
        await downloadLibraryEntry(repository, entry)
      })
      return
    }
    if (action === 'copy') {
      const link = new URL(href, window.location.href).href
      void copyStudyLink(link).then((copied) => {
        if (copied) setNotice('Link copied.')
        else setSelection({ action, entry, href: link })
      })
      return
    }
    setSelection({ action, entry, href })
  }

  return (
    <>
      <section className="surface" aria-labelledby="catalogue-title">
        <header className="surface-heading library-heading">
          {folder && <LibraryBreadcrumb repository={repository} parentId={folder.parentId} title={folder.title} />}
          <div className="library-title-row">
            <h1 id="catalogue-title">{folder?.title ?? 'Study files'}</h1>
            {organizer && <div className="library-create">
              <Button type="button" size="icon" variant="outline" className="library-icon-button" aria-label="New folder" title="New folder" onClick={() => setAdding('folder')}><FolderPlus className="size-5" aria-hidden="true" /></Button>
              <Button type="button" size="icon" className="library-icon-button" aria-label="New song" title="New song" onClick={() => setAdding('song')}><FilePlus className="size-5" aria-hidden="true" /></Button>
            </div>}
          </div>
          <div className="library-tools">
            <div className="search-field catalogue-search"><Search size={18} aria-hidden="true" /><input type="search" aria-label="Search folders and songs" value={search} maxLength={120} placeholder={folder ? 'Search this folder' : 'Search folders and songs'} onChange={(event) => setSearch(event.target.value)} /></div>
            <div className="library-view" role="group" aria-label="Study files view">
              <Button type="button" size="icon" variant="ghost" className="library-icon-button" aria-label="List view" title="List view" aria-pressed={view === 'list'} onClick={() => onView('list')}><List className="size-5" aria-hidden="true" /></Button>
              <Button type="button" size="icon" variant="ghost" className="library-icon-button" aria-label="Grid view" title="Grid view" aria-pressed={view === 'grid'} onClick={() => onView('grid')}><LayoutGrid className="size-5" aria-hidden="true" /></Button>
            </div>
          </div>
          {download.busy ? <p role="status">Preparing ZIP…</p> : download.error ? <p role="alert" className="form-error">{download.error}</p> : notice && <p role="status">{notice}</p>}
        </header>
        <CatalogueList key={`${revision}:${term}`} repository={repository} folderId={folderId} term={term} view={view} organizer={organizer} downloading={download.busy} onClear={() => setSearch('')} onAction={selectAction} />
      </section>
      {adding === 'folder' && <FolderForm repository={repository} folderId={folderId} onClose={() => setAdding(null)} onAdded={(id) => openCreated(id, 'folder')} />}
      {adding === 'song' && <SongForm repository={repository} folderId={folderId} onClose={() => setAdding(null)} onAdded={(id) => openCreated(id, 'song')} />}
      {selection && <LibraryEntryDialog selection={selection} repository={repository} currentFolder={folderId} onClose={() => setSelection(null)} onSaved={() => { setSelection(null); onChange() }} />}
    </>
  )
}

function CatalogueList({ repository, folderId, term, view, organizer, downloading, onClear, onAction }: {
  repository: StudyRepository; folderId: string | null; term: string; view: LibraryView; organizer: boolean; downloading: boolean
  onClear: () => void; onAction: (action: EntryAction, entry: LibraryEntry, href: string) => void
}) {
  const list = useInfiniteLoad((offset, signal) => repository.listLibrary(folderId, term, offset, infinitePageSize, signal))
  if (!list.items.length) {
    if (list.pending || list.failed) return <LoadState failed={list.failed} retry={list.retry} loading="Loading folders and songs…" />
    return <EmptyState title={term ? 'No folders or songs match that search.' : 'No folders or songs here yet.'}>
      {term && <Button variant="outline" onClick={onClear}>Clear search</Button>}
    </EmptyState>
  }

  return <>
    <ul className={`library-entries library-entries-${view}`}>{list.items.map((entry) => {
      const href = entry.kind === 'folder' ? folderHref(entry.id) : songHref(entry.id)
      const Icon = entry.kind === 'folder' ? Folder : Music2
      return <li className="library-entry" data-entry-kind={entry.kind} key={`${entry.kind}:${entry.id}`}>
        <a className="library-entry-link" href={href}>
          <span className="list-icon"><Icon size={20} aria-hidden="true" /></span>
          <span className="library-entry-name"><strong>{entry.title}</strong><small>{entry.kind === 'folder' ? 'Folder' : entry.composer ?? 'Song'}</small></span>
        </a>
        <EntryMenu title={entry.title} organizer={organizer} downloading={downloading} onSelect={(action) => onAction(action, entry, href)} />
      </li>
    })}</ul>
    <InfiniteFooter {...list} label="entries" />
  </>
}

function SongDetail({ repository, profile, revision, onChange, id, fileId }: WorkspaceProps & { id: string; fileId: string | null }) {
  const piece = useLoad(id, (signal) => repository.findSong(id, signal))
  const files = useLoad(`${id}:${revision}`, (signal) => repository.listFiles(id, signal))
  const song = piece.result.status === 'ready' ? piece.result.data : null

  if (song) return <>
    <div className="song-breadcrumb"><LibraryBreadcrumb repository={repository} parentId={song.folderId} title={song.title} /></div>
    <SongFiles key={fileId ?? 'song'} song={song} repository={repository} files={files} linkedFileId={fileId} organizer={profile.role === 'organizer'} onChange={onChange} />
  </>

  return <section className="surface">
    {piece.result.status === 'ready' ? <EmptyState title="This song could not be found.">
      <a href={folderHref(null)} className="inline-link">All study files</a>
    </EmptyState> : <LoadState failed={piece.result.status === 'error'} retry={piece.retry} />}
  </section>
}

function SongFiles({ song, repository, files, linkedFileId, organizer, onChange }: {
  song: Song; repository: StudyRepository; files: ReturnType<typeof useLoad<StudyFile[]>>; linkedFileId: string | null; organizer: boolean; onChange: () => void
}) {
  const player = useAudioPlayer()
  const [adding, setAdding] = useState<StudySection | null>(null)
  const [browsing, setBrowsing] = useState<StudySection | null>(null)
  const [openedId, setOpenedId] = useState(linkedFileId)
  const [selection, setSelection] = useState<{ action: FileAction; file: StudyFile; href: string } | null>(null)
  const [linkCopied, setLinkCopied] = useState(false)
  const items = files.result.status === 'ready' ? files.result.data : []
  const opened = items.find((file) => file.id === openedId)
  const bySection: Record<StudySection, StudyFile[]> = { score: [], lyrics: [], voices: [], audios: [] }
  const materialTitle = opened?.title ?? (openedId ? 'Study file' : browsing && studySections[browsing])
  for (const file of items) bySection[sectionFor(file)].push(file)

  function openSection(section: StudySection) {
    setLinkCopied(false)
    const sectionFiles = bySection[section]
    if (sectionFiles.length === 1) setOpenedId(sectionFiles[0].id)
    else setBrowsing(section)
  }

  function closeMaterial() {
    setLinkCopied(false)
    setOpenedId(null)
    setBrowsing(null)
    if (linkedFileId) window.location.hash = songHref(song.id)
  }

  function selectFileAction(action: FileAction, file: StudyFile) {
    setLinkCopied(false)
    const href = new URL(songHref(song.id, file.id), window.location.href).href
    if (action === 'copy') {
      void copyStudyLink(href).then((copied) => {
        if (copied) setLinkCopied(true)
        else setSelection({ action, file, href })
      })
    } else {
      setSelection({ action, file, href })
    }
  }

  function fileMenu(file: StudyFile) {
    return <FileMenu title={file.title} organizer={organizer} onSelect={(action) => selectFileAction(action, file)} />
  }

  return <>
    <div className="page-heading"><div><h1>{song.title}</h1>{song.composer && <p>{song.composer}</p>}</div></div>
    {linkCopied && !materialTitle && <p className="file-link-notice" role="status">Link copied.</p>}
    {files.result.status !== 'ready' ? <section className="surface"><LoadState failed={files.result.status === 'error'} retry={files.retry} loading="Loading study materials…" /></section> : (
      <div className="material-grid">
        {sections.map(({ id, icon: Icon }) => {
          const items = bySection[id]
          const label = studySections[id]
          return <section className="surface material-card" aria-label={label} key={id}>
            <button className="material-open" type="button" disabled={!items.length} aria-label={`Open ${label.toLowerCase()}`} onClick={() => openSection(id)}>
              <span className="list-icon"><Icon size={21} aria-hidden="true" /></span>
              <span className="material-title">{label}</span>
              <span className="material-description">{items.length > 1 ? `${items.length} items` : items[0]?.title ?? 'Nothing added yet'}</span>
            </button>
            {items.length === 1 && <div className="material-menu">{fileMenu(items[0])}</div>}
            {(id === 'score' || id === 'lyrics') && items.length > 1 && <div className="material-menu"><FileGroupMenu title={label.toLowerCase()} files={items} organizer={organizer} onSelect={selectFileAction} /></div>}
            {organizer && <Button type="button" variant="outline" size="icon" className="material-add" aria-label={`Add ${label.toLowerCase()}`} onClick={() => setAdding(id)}><Plus /></Button>}
          </section>
        })}
      </div>
    )}
    {adding && <FileForm song={song} section={adding} repository={repository} onClose={() => setAdding(null)} onSaved={() => { setAdding(null); onChange() }} />}
    {selection ? <StudyFileDialog {...selection} songId={song.id} repository={repository} onClose={() => {
      setSelection(null)
      if (selection.action === 'delete') onChange()
    }} onSaved={(newTitle) => {
      if (newTitle) player.rename(selection.file.id, newTitle)
      if (selection.action === 'delete') player.stop(selection.file.id)
      if (selection.action === 'delete' && openedId === selection.file.id) {
        if (browsing) setOpenedId(null)
        else closeMaterial()
      }
      setSelection(null)
      onChange()
    }} /> : materialTitle && <Modal title={materialTitle} description={song.title} onClose={closeMaterial} wide={Boolean(opened?.path && isDocument(opened.kind))} className="material-dialog">
      <div className="material-dialog-content">
      {linkCopied && <p className="file-link-notice file-link-notice-dialog" role="status">Link copied.</p>}
      {files.result.status !== 'ready' ? <LoadState failed={files.result.status === 'error'} retry={files.retry} loading="Loading study materials…" /> :
        opened ? <FilePreview key={opened.id} file={opened} songTitle={song.title} repository={repository} menu={isDocument(opened.kind) ? undefined : fileMenu(opened)} onBack={browsing ? () => setOpenedId(null) : undefined} /> :
        openedId ? <EmptyState title="This file could not be found." /> :
        browsing && (bySection[browsing].length ? <ul className="material-list">{bySection[browsing].map((file) => <li key={file.id}>
          <button className="material-row-open" type="button" onClick={() => { setLinkCopied(false); setOpenedId(file.id) }}>
            <span className="list-icon">{isDocument(file.kind) ? <FileText size={19} aria-hidden="true" /> : <Headphones size={19} aria-hidden="true" />}</span>
            <span><strong>{file.title}</strong><small>{file.voice ?? (file.path ? fileKinds[file.kind] : 'Text')}</small></span>
          </button>
          {!isDocument(file.kind) && fileMenu(file)}
        </li>)}</ul> : <EmptyState title="No files here yet." />)}
      </div>
    </Modal>}
  </>
}

function FilePreview({ file, songTitle, repository, menu, onBack }: {
  file: StudyFile; songTitle: string; repository: StudyRepository; menu?: ReactNode; onBack?: () => void
}) {
  return <div className="file-preview">
    {(onBack || menu) && <div className="file-preview-tools">
      {onBack && <Button variant="ghost" onClick={onBack}><ArrowLeft /> Back to files</Button>}
      {menu}
    </div>}
    {isDocument(file.kind) ? <DocumentPreview file={file} repository={repository} /> : <RecordingPreview file={file} songTitle={songTitle} repository={repository} />}
  </div>
}

function DocumentPreview({ file, repository }: { file: StudyFile; repository: StudyRepository }) {
  const urls = useRef(new Set<string>())
  const resource = useLoad(file.id, async (signal) => {
    if (file.path === null) return { text: await repository.readLyrics(file.id, signal) }
    const url = await repository.openFile(file)
    if (url.startsWith('blob:')) {
      if (signal.aborted) URL.revokeObjectURL(url)
      else urls.current.add(url)
    }
    return { url }
  })
  useEffect(() => {
    const activeUrls = urls.current
    return () => { for (const url of activeUrls) URL.revokeObjectURL(url); activeUrls.clear() }
  }, [])

  if (resource.result.status !== 'ready') return <LoadState failed={resource.result.status === 'error'} retry={resource.retry} loading="Opening material…" />
  if (resource.result.data.text !== undefined) return <div className="lyrics-preview">{resource.result.data.text}</div>

  const image = file.mediaType?.startsWith('image/')
  const url = resource.result.data.url
  return <>
    {image ? <img className="document-image" src={url} alt={file.title} decoding="async" referrerPolicy="no-referrer" /> :
      <iframe className="pdf-preview" src={url} title={file.title} referrerPolicy="no-referrer" />}
    <Button asChild variant="outline"><a href={url} target="_blank" rel="noopener noreferrer">Open {image ? 'image' : 'PDF'} in new tab <ArrowRight /></a></Button>
  </>
}
