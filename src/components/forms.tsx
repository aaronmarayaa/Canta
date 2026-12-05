import { useChoirDirectory } from '@/lib/choir-directory'
import { useRef, useState, type FormEvent } from 'react'
import { Upload } from 'lucide-react'
import { audioKinds, defaultVoices, fileKinds, isDocument, lyricsLimit, manilaDay, studySections, type DashboardPost, type FileKind, type GroupId, type PostKind, type PracticePhoto, type Profile, type Song, type StudyRepository, type StudySection } from '@/lib/study'
import { useLoad } from '@/lib/use-load'
import { useSave } from '@/lib/use-save'
import { FormActions, Modal } from './workspace'
import { SongDirectoryPicker, SongPicker } from './song-picker'
import { Button } from './ui/button'

type FormProps = { repository: StudyRepository; onClose: () => void; onSaved: () => void }

function submitValues(event: FormEvent<HTMLFormElement>) {
  event.preventDefault()
  return new FormData(event.currentTarget)
}

function textField(values: FormData, key: string) {
  return String(values.get(key) ?? '').trim()
}

type AddEntryProps = Omit<FormProps, 'onSaved'> & { folderId: string | null; onAdded: (id: string) => void }

export function FolderForm({ repository, folderId, onClose, onAdded }: AddEntryProps) {
  const [id] = useState(() => crypto.randomUUID())
  const save = useSave(() => onAdded(id))

  function submit(event: FormEvent<HTMLFormElement>) {
    const values = submitValues(event)
    void save.run(async () => {
      const title = textField(values, 'title')
      if (!title) throw new Error('Enter a folder name.')
      await repository.addFolder({ id, title, parentId: folderId })
    })
  }

  return <Modal title="New folder" busy={save.busy} onClose={onClose}>
    <form className="dialog-form" onSubmit={submit}>
      <label>Folder name<input name="title" required maxLength={160} disabled={save.busy} /></label>
      <FormActions {...save} action="Create folder" pending="Saving…" onClose={onClose} />
    </form>
  </Modal>
}

export function SongForm({ repository, folderId, onClose, onAdded }: AddEntryProps) {
  const [id] = useState(() => crypto.randomUUID())
  const save = useSave(() => onAdded(id))

  function submit(event: FormEvent<HTMLFormElement>) {
    const values = submitValues(event)
    const title = textField(values, 'title')
    const composer = textField(values, 'composer') || null
    void save.run(async () => {
      if (!title) throw new Error('Enter a song title.')
      await repository.addSong({ id, title, composer, folderId })
    })
  }

  return (
    <Modal title="New song" description="Add a song for its sheets, lyrics, and recordings." busy={save.busy} onClose={onClose}>
      <form className="dialog-form" onSubmit={submit}>
        <label>Song title<input name="title" required maxLength={160} placeholder="e.g. Ave Verum Corpus" disabled={save.busy} /></label>
        <label>Composer or arranger (optional)<input name="composer" maxLength={160} placeholder="e.g. Wolfgang Amadeus Mozart" disabled={save.busy} /></label>
        <FormActions {...save} action="Create song" pending="Saving…" onClose={onClose} />
      </form>
    </Modal>
  )
}

export function FileForm({ repository, onClose, onSaved, song, section }: FormProps & { song: Song; section: StudySection }) {
  const [id, setId] = useState(() => crypto.randomUUID())
  const [audioKind, setAudioKind] = useState<(typeof audioKinds)[number]>('minus_one')
  const kind: FileKind = section === 'audios' ? audioKind : section === 'voices' ? 'voice_track' : section
  const [voice, setVoice] = useState('')
  const [lyricsFormat, setLyricsFormat] = useState('file')
  const hasVoice = kind === 'score' || kind === 'voice_track'
  const typingLyrics = section === 'lyrics' && lyricsFormat === 'text'
  const documents = isDocument(kind)
  const acceptedFiles = documents ? `.pdf,.jpg,.jpeg,.png,.webp${kind === 'lyrics' ? ',.txt' : ''}` : '.mp3,.wav,.m4a,.aac,.ogg,.flac'
  const fileFormats = documents ? 'PDF, JPEG, PNG, WebP' : 'MP3, WAV, M4A, AAC, OGG, FLAC'
  const voices = useLoad(`${hasVoice}`, (signal) => hasVoice ? repository.listVoices(signal) : Promise.resolve(defaultVoices))
  const voiceNames = voices.result.status === 'ready' ? voices.result.data : defaultVoices
  const save = useSave(onSaved)

  function submit(event: FormEvent<HTMLFormElement>) {
    const values = submitValues(event)
    void save.run(async () => {
      const file = values.get('file')
      const rawTitle = textField(values, 'title')
      const textUpload = kind === 'lyrics' && file instanceof File && /\.txt$/i.test(file.name) ? file : null
      if (typingLyrics || textUpload) {
        if (textUpload && textUpload.size > lyricsLimit * 4 + 3) throw new Error('Use a text file with up to 40,000 characters.')
        const body = (textUpload ? await textUpload.text() : String(values.get('lyrics-body') ?? '')).replace(/\r\n?/g, '\n')
        if (!body.trim() || body.length > lyricsLimit || body.includes('\0')) throw new Error('Enter plain-text lyrics with up to 40,000 characters.')
        const title = rawTitle || textUpload?.name.replace(/\.[^.]+$/, '').slice(0, 160) || 'Lyrics'
        await repository.addLyrics({ id, songId: song.id, title, body, fileName: textUpload?.name ?? null })
        return
      }
      if (!(file instanceof File) || !file.name) throw new Error('Choose a file to upload.')
      const part = hasVoice ? (voice === 'new' ? textField(values, 'new-voice') : voice) || null : null
      if (hasVoice && voice === 'new' && !part) throw new Error('Enter a voice part.')
      if (kind === 'voice_track' && !part) throw new Error('Choose a voice part for the track.')
      const title = rawTitle || file.name.replace(/\.[^.]+$/, '').slice(0, 160) || fileKinds[kind]
      await repository.addFile({ id, songId: song.id, file, kind, title, voice: part })
    })
  }

  return (
    <Modal title={`Add ${studySections[section].toLowerCase()}`} description={song.title} busy={save.busy} onClose={onClose}>
      <form className="dialog-form" onSubmit={submit}>
        <fieldset disabled={save.busy} className="form-fieldset">
          {section === 'audios' && <label>Recording type<select value={audioKind} onChange={(event) => {
            const next = audioKinds.find((value) => value === event.target.value)
            if (next) setAudioKind(next)
          }}>
            {audioKinds.map((value) => <option key={value} value={value}>{fileKinds[value]}</option>)}
          </select></label>}
          {hasVoice && <label>Voice part<select required={kind === 'voice_track'} value={voice} onChange={(event) => setVoice(event.target.value)}>
            <option value="">{kind === 'score' ? 'Full score (all voices)' : 'Choose a voice'}</option>
            {voiceNames.map((name) => <option key={name}>{name}</option>)}
            <option value="new">Add a voice part</option>
          </select></label>}
          {hasVoice && voice === 'new' && <label>New voice name<input name="new-voice" required maxLength={60} placeholder="e.g. Baritone" /></label>}
          {section === 'lyrics' && <label>Lyrics format<select value={lyricsFormat} onChange={(event) => setLyricsFormat(event.target.value)}>
            <option value="file">Upload a file</option><option value="text">Type lyrics</option>
          </select></label>}
          <label>Display title (optional)<input name="title" maxLength={160} placeholder={typingLyrics ? 'Lyrics' : 'Use the file name'} /></label>
          {typingLyrics ? <label>Lyrics<textarea name="lyrics-body" rows={8} maxLength={lyricsLimit} required /></label> :
            <label className="upload-field"><span><Upload size={18} /> Choose file</span>
              <input name="file" type="file" required accept={acceptedFiles} onChange={() => setId(crypto.randomUUID())} />
              <small>{fileFormats} up to {documents ? 25 : 100} MB{kind === 'lyrics' && ' · TXT up to 40,000 characters'}</small>
            </label>}
        </fieldset>
        <FormActions {...save} action={typingLyrics ? 'Save lyrics' : 'Upload file'} pending={typingLyrics ? 'Saving…' : 'Uploading…'} onClose={onClose} />
      </form>
    </Modal>
  )
}

export function PostForm({ repository, onClose, onSaved, kind, post }: FormProps & { kind: PostKind; post?: DashboardPost }) {
  const [id] = useState(() => post?.id ?? crypto.randomUUID())
  const [songs, setSongs] = useState<Song[]>(() => post?.songs ?? [])
  const save = useSave(onSaved)
  const priority = kind === 'priority'
  const label = priority ? 'practice priority' : 'announcement'

  function submit(event: FormEvent<HTMLFormElement>) {
    const values = submitValues(event)
    const title = textField(values, 'title')
    const message = textField(values, 'message')
    void save.run(async () => {
      if (priority && !songs.length) throw new Error('Select at least one song.')
      if (!priority && (!title || !message)) throw new Error('Enter a title and message.')
      const content = { title: title || null, message: message || null, songs }
      if (post) await repository.editPost(id, content)
      else await repository.addPost({ id, kind, ...content })
    })
  }

  return (
    <Modal title={`${post ? 'Edit' : 'New'} ${label}`} busy={save.busy} onClose={onClose}>
      <form className="dialog-form" onSubmit={submit}>
        <fieldset className="form-fieldset" disabled={save.busy}>
          <label>{priority ? 'Title (optional)' : 'Title'}<input name="title" defaultValue={post?.title ?? ''} required={!priority} maxLength={120} /></label>
          {priority && (post ? <SongPicker repository={repository} selected={songs} onChange={setSongs} required /> :
            <SongDirectoryPicker repository={repository} selected={songs} onChange={setSongs} />)}
          <label>{priority ? 'Message (optional)' : 'Message'}<textarea name="message" defaultValue={post?.message ?? ''} rows={4} maxLength={1600} required={!priority} /></label>
        </fieldset>
        <FormActions {...save} action={post ? 'Save changes' : `Publish ${kind}`} pending={post ? 'Saving…' : 'Publishing…'} onClose={onClose} />
      </form>
    </Modal>
  )
}

export function ArchivePostsDialog({ title, description, action, onArchive, onClose, onSaved }: {
  title: string; description: string; action: string; onArchive: () => Promise<void>; onClose: () => void; onSaved: () => void
}) {
  const save = useSave(onSaved)
  return <Modal title={title} busy={save.busy} onClose={onClose}>
    <form className="dialog-form" onSubmit={(event) => { event.preventDefault(); void save.run(onArchive) }}>
      <p>{description}</p>
      <FormActions {...save} action={action} pending="Archiving…" destructive onClose={onClose} />
    </form>
  </Modal>
}

export function PracticeForm({ repository, profile, onClose, onSaved }: FormProps & { profile: Profile }) {
  const { groups } = useChoirDirectory()
  const [id] = useState(() => crypto.randomUUID())
  const [songs, setSongs] = useState<Song[]>([])
  const [photo, setPhoto] = useState<PracticePhoto>()
  const photoInput = useRef<HTMLInputElement>(null)
  const save = useSave(onSaved)
  const [today] = useState(() => manilaDay())

  function submit(event: FormEvent<HTMLFormElement>) {
    const values = submitValues(event)
    const date = textField(values, 'date')
    const startsAt = new Date(`${date}T${textField(values, 'start')}:00+08:00`)
    const endsAt = new Date(`${date}T${textField(values, 'end')}:00+08:00`)
    const venue = textField(values, 'venue')
    const names = textField(values, 'attendees').split(/[\n,]/).map((name) => name.trim()).filter(Boolean)
    const attendees = [...new Map(names.map((name) => [name.toLowerCase(), name])).values()]
    const groupId = profile.groupId ?? textField(values, 'group') as GroupId
    void save.run(async () => {
      if (!groups.some(({ id: value }) => value === groupId)) throw new Error('Choose a choir group.')
      if (!Number.isFinite(+startsAt) || !Number.isFinite(+endsAt) || endsAt <= startsAt) throw new Error('Choose an end time later than the start time.')
      if (!venue || !songs.length || !attendees.length) throw new Error('Enter the practice place, at least one song, and at least one attendee.')
      if (attendees.length > 100 || attendees.some((name) => name.length > 100)) throw new Error('Use up to 100 attendees with names of up to 100 characters each.')
      await repository.addPractice({ id, groupId, startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString(), venue, songs, attendees, photo })
    })
  }

  return (
    <Modal title="Log a practice" description="Record the rehearsal time, the songs you worked on, and who attended. Times are in Philippine time." busy={save.busy} onClose={onClose}>
      <form className="dialog-form" onSubmit={submit}>
        <fieldset className="form-fieldset" disabled={save.busy}>
          {profile.role === 'organizer' && <label>Choir group<select name="group" defaultValue="" required>
            <option value="" disabled>Choose a choir group</option>
            {groups.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}
          </select></label>}
          <div className="form-row practice-dates">
            <label>Date<input name="date" type="date" required defaultValue={today} /></label>
            <label>Start time<input name="start" type="time" required /></label>
            <label>End time<input name="end" type="time" required /></label>
          </div>
          <label>Practice place<input name="venue" required maxLength={160} placeholder="e.g. Locale ng Gapan" /></label>
          <SongDirectoryPicker repository={repository} selected={songs} onChange={setSongs} />
          <label>Attendees<textarea name="attendees" required rows={3} maxLength={10_100} placeholder="Enter names separated by commas or new lines" /></label>
          <div className="grid gap-1">
            <label className="upload-field"><span><Upload size={18} aria-hidden="true" /> Practice photo (optional)</span>
              <input ref={photoInput} type="file" accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" aria-describedby="practice-photo-formats" onChange={(event) => {
                const file = event.currentTarget.files?.[0]
                setPhoto(file ? { id: crypto.randomUUID(), file } : undefined)
              }} />
              <small id="practice-photo-formats">JPEG, PNG, or WebP up to 5 MB</small>
            </label>
            {photo && <Button type="button" variant="ghost" className="justify-self-start" onClick={() => {
              if (photoInput.current) {
                photoInput.current.value = ''
                photoInput.current.focus()
              }
              setPhoto(undefined)
            }}>Remove photo</Button>}
          </div>
        </fieldset>
        <FormActions {...save} action="Save practice" pending="Saving…" onClose={onClose} />
      </form>
    </Modal>
  )
}
