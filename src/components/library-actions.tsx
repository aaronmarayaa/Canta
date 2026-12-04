import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { ArrowLeft, ChevronRight, Download, EllipsisVertical, Folder, FolderInput, Info, Link, Pencil, Trash2 } from 'lucide-react'
import { DropdownMenu } from 'radix-ui'
import { formatDate, type LibraryDetails, type LibraryEdit, type LibraryEntry, type StudyFile, type StudyFolder, type StudyRepository } from '@/lib/study'
import { infinitePageSize, useInfiniteLoad, useLoad } from '@/lib/use-load'
import { useSave } from '@/lib/use-save'
import { Button } from './ui/button'
import { EmptyState, FormActions, InfiniteFooter, LoadState, Modal } from './workspace'

const menuActions = {
  download: { label: 'Download', icon: Download },
  rename: { label: 'Rename', icon: Pencil, organizer: true },
  move: { label: 'Move', icon: FolderInput, organizer: true },
  copy: { label: 'Copy link', icon: Link },
  details: { label: 'Details', icon: Info },
  delete: { label: 'Delete', icon: Trash2, organizer: true },
} as const

const catalogueActions = ['download', 'rename', 'move', 'copy', 'details', 'delete'] as const
const fileActions = ['rename', 'copy', 'details', 'delete'] as const
export type EntryAction = keyof typeof menuActions
export type FileAction = (typeof fileActions)[number]
export type EntryDialog = { action: Exclude<EntryAction, 'download'>; entry: LibraryEntry; href: string }

type MenuProps<Action> = { title: string; organizer: boolean; onSelect: (action: Action) => void }

export function EntryMenu({ title, ...props }: MenuProps<EntryAction> & { downloading: boolean }) {
  return <ActionMenu title={title}><ActionItems {...props} actions={catalogueActions} /></ActionMenu>
}

export function FileMenu({ title, ...props }: MenuProps<FileAction>) {
  return <ActionMenu title={title}><ActionItems {...props} actions={fileActions} /></ActionMenu>
}

export function FileGroupMenu({ title, files, organizer, onSelect }: {
  title: string; files: StudyFile[]; organizer: boolean; onSelect: (action: FileAction, file: StudyFile) => void
}) {
  const [selected, setSelected] = useState<StudyFile | null>(null)
  const back = useRef<HTMLDivElement>(null)
  const restoreFocus = useRef<string | null>(null)

  useEffect(() => { if (selected) back.current?.focus() }, [selected])

  return <ActionMenu title={title} onClose={() => setSelected(null)}>
    {selected ? <>
      <DropdownMenu.Item ref={back} className="library-menu-item" onSelect={(event) => {
        event.preventDefault()
        restoreFocus.current = selected.id
        setSelected(null)
      }}><ArrowLeft size={16} aria-hidden="true" /> All files</DropdownMenu.Item>
      <DropdownMenu.Label className="file-group-label">{selected.title}</DropdownMenu.Label>
      <ActionItems actions={fileActions} organizer={organizer} onSelect={(action) => onSelect(action, selected)} />
    </> : files.map((file) => <DropdownMenu.Item key={file.id} className="library-menu-item file-group-trigger" ref={(element) => {
      if (element && restoreFocus.current === file.id) {
        restoreFocus.current = null
        element.focus()
      }
    }} onSelect={(event) => { event.preventDefault(); setSelected(file) }}>
      <span>{file.title}</span><ChevronRight size={16} aria-hidden="true" />
    </DropdownMenu.Item>)}
  </ActionMenu>
}

function ActionMenu({ title, children, onClose }: { title: string; children: ReactNode; onClose?: () => void }) {
  const trigger = useRef<HTMLButtonElement>(null)
  const [dialog, setDialog] = useState<HTMLDialogElement | null>(null)

  return <DropdownMenu.Root modal={false} onOpenChange={(open) => {
    if (open) setDialog(trigger.current?.closest('dialog') ?? null)
    else onClose?.()
  }}>
    <DropdownMenu.Trigger asChild>
      <Button ref={trigger} type="button" variant="ghost" size="icon" className="library-icon-button" title="More actions" aria-label={`More actions for ${title}`}>
        <EllipsisVertical className="size-5" aria-hidden="true" />
      </Button>
    </DropdownMenu.Trigger>
    <DropdownMenu.Portal container={dialog ?? undefined}>
      <DropdownMenu.Content className="library-menu" align="end" sideOffset={4} collisionPadding={10}>
        {children}
      </DropdownMenu.Content>
    </DropdownMenu.Portal>
  </DropdownMenu.Root>
}

function ActionItems<Action extends EntryAction>({ actions, organizer, downloading, onSelect }: Omit<MenuProps<Action>, 'title'> & {
  actions: readonly Action[]; downloading?: boolean
}) {
  return actions.map((id) => {
    const item = menuActions[id]
    if ('organizer' in item && !organizer) return null
    const { icon: Icon, label } = item
    return <DropdownMenu.Item key={id} className={`library-menu-item${id === 'delete' ? ' library-menu-delete' : ''}`} disabled={id === 'download' && downloading} onSelect={() => onSelect(id)}>
      <Icon size={17} aria-hidden="true" />{label}
    </DropdownMenu.Item>
  })
}

function StudyLinkDialog({ title, href, onClose }: { title: string; href: string; onClose: () => void }) {
  return <Modal title="Copy link" description={title} onClose={onClose}>
    <div className="dialog-form"><label>Study link<input readOnly value={href} onFocus={(event) => event.currentTarget.select()} /></label></div>
  </Modal>
}

export function LibraryEntryDialog({ selection, repository, currentFolder, onClose, onSaved }: {
  selection: EntryDialog; repository: StudyRepository; currentFolder: string | null; onClose: () => void; onSaved: () => void
}) {
  const { action, entry, href } = selection
  const save = useSave(onSaved)
  const [path, setPath] = useState<StudyFolder[]>([])
  const destination = path.at(-1)?.id ?? null
  const edit = (change: LibraryEdit) => void save.run(() => repository.editLibrary(entry, change))

  if (action === 'details') return <StudyDetailsDialog id={entry.id} titleLabel={entry.kind === 'folder' ? 'Folder name' : 'Song title'} load={(signal) => repository.libraryDetails(entry, signal)} onClose={onClose} />
  if (action === 'copy') return <StudyLinkDialog title={entry.title} href={href} onClose={onClose} />

  if (action === 'rename') {
    function rename(event: FormEvent<HTMLFormElement>) {
      event.preventDefault()
      const title = String(new FormData(event.currentTarget).get('title') ?? '').trim()
      if (title) edit({ action: 'rename', title })
      else void save.run(() => Promise.reject(new Error('Enter a name.')))
    }

    return <Modal title={`Rename ${entry.kind}`} busy={save.busy} onClose={onClose}>
      <form className="dialog-form" onSubmit={rename}>
        <label>{entry.kind === 'folder' ? 'Folder name' : 'Song title'}<input name="title" required maxLength={160} defaultValue={entry.title} disabled={save.busy} /></label>
        <FormActions {...save} action="Save name" pending="Saving…" onClose={onClose} />
      </form>
    </Modal>
  }

  if (action === 'delete') return <Modal title={`Delete ${entry.kind}?`} description={entry.title} busy={save.busy} onClose={onClose}>
    <form className="dialog-form" onSubmit={(event) => { event.preventDefault(); edit({ action: 'delete' }) }}>
      <p>{entry.kind === 'folder' ? 'This removes the folder and everything inside it from Study files.' : 'This removes the song and its study materials from Study files.'} Existing practice logs and priorities keep their song titles.</p>
      {save.error && <p className="form-error" role="alert">{save.error}</p>}
      <footer className="form-actions">
        <Button type="button" variant="outline" disabled={save.busy} onClick={onClose}>Cancel</Button>
        <Button type="submit" variant="destructive" disabled={save.busy}>{save.busy ? 'Deleting…' : 'Delete'}</Button>
      </footer>
    </form>
  </Modal>

  return <Modal title={`Move ${entry.kind}`} description={entry.title} busy={save.busy} onClose={onClose}>
    <div className="dialog-form">
      <div className="move-location">
        {path.length > 0 && <Button type="button" variant="ghost" size="icon" aria-label="Parent folder" onClick={() => setPath(path.slice(0, -1))} disabled={save.busy}><ArrowLeft aria-hidden="true" /></Button>}
        <p>{['Study files', ...path.map(({ title }) => title)].join(' / ')}</p>
      </div>
      <MoveFolders key={destination ?? 'root'} repository={repository} parentId={destination} moving={entry} busy={save.busy} onOpen={(folder) => setPath([...path, folder])} />
      {save.error && <p className="form-error" role="alert">{save.error}</p>}
      <footer className="form-actions">
        <Button type="button" variant="outline" disabled={save.busy} onClick={onClose}>Cancel</Button>
        <Button type="button" disabled={save.busy || currentFolder === destination} onClick={() => edit({ action: 'move', folderId: destination })}>{save.busy ? 'Moving…' : 'Move here'}</Button>
      </footer>
    </div>
  </Modal>
}

function MoveFolders({ repository, parentId, moving, busy, onOpen }: {
  repository: StudyRepository; parentId: string | null; moving: LibraryEntry; busy: boolean; onOpen: (folder: StudyFolder) => void
}) {
  const root = useRef<HTMLDivElement>(null)
  const list = useInfiniteLoad((offset, signal) => repository.listFolders(parentId, offset, infinitePageSize, signal))
  const folders = list.items.filter((folder) => moving.kind !== 'folder' || moving.id !== folder.id)

  if (!list.items.length && (list.pending || list.failed)) return <LoadState failed={list.failed} retry={list.retry} loading="Loading folders…" />

  return <div className="move-folder-scroll" ref={root}>
    {folders.length ? <ul className="move-folders">{folders.map((folder) => <li key={folder.id}>
      <button type="button" className="move-folder" disabled={busy} onClick={() => onOpen(folder)}><Folder size={17} aria-hidden="true" />{folder.title}</button>
    </li>)}</ul> : !list.hasMore && <p className="muted">No subfolders.</p>}
    <InfiniteFooter {...list} scrollRoot={root} label="folders" />
  </div>
}

export function StudyFileDialog({ action, file, songId, href, repository, onClose, onSaved }: {
  action: FileAction; file: StudyFile; songId: string; href: string; repository: StudyRepository; onClose: () => void; onSaved: (newTitle?: string) => void
}) {
  const save = useSave()
  if (action === 'copy') return <StudyLinkDialog title={file.title} href={href} onClose={onClose} />
  if (action === 'details') return <StudyDetailsDialog id={file.id} titleLabel="Title" hasUpload={file.path !== null} load={(signal) => repository.fileDetails(songId, file.id, signal)} onClose={onClose} />

  const rename = action === 'rename'
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const title = String(new FormData(event.currentTarget).get('title') ?? '').trim()
    void save.run(async () => {
      if (action === 'rename') {
        if (!title) throw new Error('Enter a file title.')
        await repository.editFile(songId, file.id, { action, title })
      } else await repository.editFile(songId, file.id, { action: 'delete' })
      onSaved(action === 'rename' ? title : undefined)
    })
  }

  return <Modal title={rename ? 'Rename file' : 'Delete file?'} description={rename ? undefined : file.title} busy={save.busy} onClose={onClose}>
    <form className="dialog-form" onSubmit={submit}>
      {rename ? <label>File title<input name="title" required maxLength={160} defaultValue={file.title} disabled={save.busy} /></label> :
        <p>This file will be removed from Study files.</p>}
      <FormActions {...save} action={rename ? 'Save name' : 'Delete'} pending={rename ? 'Saving…' : 'Deleting…'} destructive={!rename} onClose={onClose} />
    </form>
  </Modal>
}

function StudyDetailsDialog({ id, titleLabel, load, onClose, hasUpload }: {
  id: string; titleLabel: string; load: (signal: AbortSignal) => Promise<LibraryDetails | null>; onClose: () => void; hasUpload?: boolean
}) {
  const details = useLoad(id, load)
  const entry = details.result.status === 'ready' ? details.result.data : null
  return <Modal title="Details" onClose={onClose}>
    {details.result.status !== 'ready' ? <LoadState failed={details.result.status === 'error'} retry={details.retry} /> : entry ? (
      <dl className="library-details">
        <dt>{titleLabel}</dt><dd>{entry.title}</dd>
        {hasUpload !== undefined && <><dt>File name</dt><dd>{entry.fileName ?? (hasUpload ? 'Not recorded' : 'No file attached')}</dd></>}
        <dt>Created at</dt><dd>{entry.createdAt ? formatDate(entry.createdAt, { dateStyle: 'medium', timeStyle: 'short' }) : 'Date unavailable'}</dd>
        <dt>Created by</dt><dd>{entry.creatorName ?? 'Unknown'}</dd>
      </dl>
    ) : <EmptyState title="This entry is no longer available." />}
  </Modal>
}
