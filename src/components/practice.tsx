import { useChoirDirectory } from '@/lib/choir-directory'
import { useRef, useState } from 'react'
import { Clock3, MapPin, Plus, Search, Users } from 'lucide-react'
import { formatDate, groupName, manilaDay, manilaDayRange, practiceLength, practiceTime, type DateRange, type GroupId, type PracticeSummary, type StudyRepository } from '@/lib/study'
import { infinitePageSize, useDebounced, useInfiniteLoad, useLoad } from '@/lib/use-load'
import { PracticeForm } from './forms'
import { Button } from './ui/button'
import { EmptyState, InfiniteFooter, LoadState, Modal, type WorkspaceProps } from './workspace'

type DateFilter = 'all' | 'today' | 'yesterday' | 'date'
type PracticeSelection = { kind: 'details'; id: string } | { kind: 'attendance'; entry: PracticeSummary }

export default function Practice({ repository, profile, revision, onChange, session }: WorkspaceProps & { session: string | null }) {
  const { groups } = useChoirDirectory()
  const [adding, setAdding] = useState(false)
  const [selected, setSelected] = useState<PracticeSelection | null>(() => session ? { id: session, kind: 'details' } : null)
  const [organizerGroup, setOrganizerGroup] = useState<GroupId | null>(null)
  const [filter, setFilter] = useState<DateFilter>('all')
  const [day, setDay] = useState(() => manilaDay())
  const group = profile.role === 'organizer' ? organizerGroup : profile.groupId
  const range = filter === 'all' ? null : manilaDayRange(day)

  function changeFilter(value: DateFilter) {
    setFilter(value)
    if (value === 'today') setDay(manilaDay())
    if (value === 'yesterday') setDay(manilaDay(-1))
    if (value === 'date' && !day) setDay(manilaDay())
  }

  return (
    <>
      <section className="surface" aria-labelledby="practice-heading">
        <header className="surface-heading practice-heading">
          <div className="practice-heading-title">
            <div><h1 id="practice-heading">Practice log</h1><p>{groupName(group, groups)} · Philippine time</p></div>
            <Button type="button" size="icon" className="min-w-11" aria-label="Log practice" title="Log practice" onClick={() => setAdding(true)}><Plus aria-hidden="true" /></Button>
          </div>
          <div className="practice-filters">
            <label>Date filter<select value={filter} onChange={(event) => changeFilter(event.target.value as DateFilter)}>
              <option value="all">All dates</option><option value="today">Today</option><option value="yesterday">Yesterday</option><option value="date">Choose a date</option>
            </select></label>
            {filter === 'date' && <label>Practice date<input type="date" value={day} onInput={(event) => setDay(event.currentTarget.value)} /></label>}
            {profile.role === 'organizer' && <label>Choir group<select aria-label="Filter by choir group" value={organizerGroup ?? ''} onChange={(event) => {
              setOrganizerGroup(groups.find(({ id }) => id === event.target.value)?.id ?? null)
            }}>
              <option value="">All groups</option>{groups.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
            </select></label>}
          </div>
        </header>
        {filter !== 'all' && !range ? <EmptyState title="Choose a practice date." /> : (
          <PracticeList key={`${revision}:${group}:${range?.start ?? 'all'}`} repository={repository} group={group} range={range} onOpen={setSelected} />
        )}
      </section>
      {adding && <PracticeForm repository={repository} profile={profile} onClose={() => setAdding(false)} onSaved={() => {
        setAdding(false); setFilter('all'); setOrganizerGroup(null); onChange()
      }} />}
      {selected?.kind === 'details' && <PracticeDetailsModal id={selected.id} group={profile.groupId} repository={repository} onClose={() => setSelected(null)} />}
      {selected?.kind === 'attendance' && <AttendanceModal entry={selected.entry} repository={repository} onClose={() => setSelected(null)} />}
    </>
  )
}

function PracticeList({ repository, group, range, onOpen }: {
  repository: StudyRepository; group: GroupId | null; range: DateRange | null; onOpen: (selection: PracticeSelection) => void
}) {
  const list = useInfiniteLoad((offset, signal) => repository.listPractices(group, range, offset, infinitePageSize, signal))

  if (!list.items.length) {
    if (list.pending || list.failed) return <LoadState failed={list.failed} retry={list.retry} loading="Loading practice logs…" />
    return <EmptyState title={range ? 'No practices match this date.' : 'No practices have been logged for this group.'} />
  }

  const dates = new Map<string, PracticeSummary[]>()
  if (!range) {
    for (const entry of list.items) {
      const date = formatDate(entry.startsAt)
      const entries = dates.get(date)
      if (entries) entries.push(entry)
      else dates.set(date, [entry])
    }
  }

  return <>
    <div className="practice-list">
      {range ? <PracticeRows entries={list.items} onOpen={onOpen} /> : (
        [...dates.entries()].map(([date, entries]) => <section className="practice-day" aria-label={date} key={date}>
          <h3>{date}</h3><PracticeRows entries={entries} onOpen={onOpen} />
        </section>)
      )}
    </div>
    <InfiniteFooter {...list} label="practice logs" />
  </>
}

function PracticeRows({ entries, onOpen }: { entries: PracticeSummary[]; onOpen: (selection: PracticeSelection) => void }) {
  const { groups } = useChoirDirectory()
  return <ul>{entries.map((entry) => {
    const group = groupName(entry.groupId, groups)
    return <li className="practice-row" key={entry.id}>
      <button className="practice-summary" type="button" onClick={() => onOpen({ kind: 'details', id: entry.id })}>
        <span className="practice-title">
          <strong>{group}</strong>
          <span>{practiceTime(entry)}</span>
          <span className="practice-songs">{entry.songTitles.length ? entry.songTitles.join(' · ') : 'No songs recorded'}</span>
        </span>
      </button>
      <Button type="button" variant="ghost" size="icon" className="min-w-11 text-primary" title="Attendance" aria-label={`Attendance for ${group} at ${entry.venue}`} onClick={() => onOpen({ kind: 'attendance', entry })}><Users aria-hidden="true" /></Button>
    </li>
  })}</ul>
}

function PracticeDetailsModal({ id, group, repository, onClose }: {
  id: string; group: GroupId | null; repository: StudyRepository; onClose: () => void
}) {
  const { groups } = useChoirDirectory()
  const details = useLoad(id, (signal) => repository.findPractice(id, group, signal))
  const entry = details.result.status === 'ready' ? details.result.data : null

  return <Modal title="Practice details" description={entry ? `${groupName(entry.groupId, groups)} · ${formatDate(entry.startsAt)}` : undefined} onClose={onClose}>
    {details.result.status !== 'ready' ? <LoadState failed={details.result.status === 'error'} retry={details.retry} /> :
      !entry ? <EmptyState title="This practice is unavailable." /> : (
        <div className="practice-modal-body">
          <div className="practice-meta"><p><Clock3 size={16} aria-hidden="true" /> {practiceTime(entry)} · {practiceLength(entry)}</p><p><MapPin size={16} aria-hidden="true" /> {entry.venue}</p></div>
          <div className="practice-breakdown">
            <div><h3>Songs rehearsed</h3><ul>{entry.songs.map((song) => <li key={song.id}>
              <a className="text-link" href={`#study-files?piece=${encodeURIComponent(song.id)}`}>{song.title}</a>
            </li>)}</ul></div>
            <div><h3>Attendance</h3><p>{entry.attendeeCount} {entry.attendeeCount === 1 ? 'attendee' : 'attendees'}</p></div>
          </div>
          {entry.photoPath && <PracticePhoto id={entry.id} path={entry.photoPath} repository={repository} />}
        </div>
      )}
  </Modal>
}

function PracticePhoto({ id, path, repository }: { id: string; path: string; repository: StudyRepository }) {
  const [failedUrl, setFailedUrl] = useState<string>()
  const photo = useLoad(path, async (signal) => {
    const url = await repository.openPracticePhoto(id, path)
    if (url.startsWith('blob:')) {
      if (signal.aborted) URL.revokeObjectURL(url)
      else signal.addEventListener('abort', () => URL.revokeObjectURL(url), { once: true })
    }
    return url
  })

  const url = photo.result.status === 'ready' ? photo.result.data : null
  return <section className="practice-photo" aria-labelledby="practice-photo-heading">
    <h3 id="practice-photo-heading">Practice photo</h3>
    {url && failedUrl !== url ? (
      <img src={url} alt="Photo from this rehearsal" decoding="async" referrerPolicy="no-referrer" onError={() => setFailedUrl(url)} />
    ) : (
      <LoadState failed={photo.result.status === 'error' || !!url} retry={() => { setFailedUrl(undefined); photo.retry() }} loading="Loading practice photo…" />
    )}
  </section>
}

function AttendanceModal({ entry, repository, onClose }: {
  entry: PracticeSummary; repository: StudyRepository; onClose: () => void
}) {
  const { groups } = useChoirDirectory()
  const [search, setSearch] = useState('')
  const term = useDebounced(search.trim())

  return <Modal title="Attendance" description={`${groupName(entry.groupId, groups)} · ${formatDate(entry.startsAt)}`} onClose={onClose}>
    <div className="practice-modal-body attendance-body">
      <div className="search-field"><Search size={17} aria-hidden="true" /><input type="search" aria-label="Search attendees" placeholder="Search attendees" value={search} onChange={(event) => setSearch(event.target.value)} /></div>
      <AttendanceResults key={`${entry.id}:${term}`} entry={entry} repository={repository} search={term} />
    </div>
  </Modal>
}

function AttendanceResults({ entry, repository, search }: { entry: PracticeSummary; repository: StudyRepository; search: string }) {
  const scrollRoot = useRef<HTMLDivElement>(null)
  const list = useInfiniteLoad((offset, signal) => repository.listAttendance(entry.id, entry.groupId, search, offset, infinitePageSize, signal))

  if (!list.items.length) {
    if (list.pending || list.failed) return <LoadState failed={list.failed} retry={list.retry} loading="Loading attendees…" />
    return <p className="muted" role="status">{search ? 'No attendees match that search.' : 'No attendees recorded.'}</p>
  }

  return <div className="attendance-scroll" ref={scrollRoot} tabIndex={0} role="region" aria-label="Attendee results">
    <ul className="attendance-list">{list.items.map(({ id, name }) => <li key={id}>{name}</li>)}</ul>
    <InfiniteFooter {...list} label="attendees" scrollRoot={scrollRoot} />
  </div>
}
