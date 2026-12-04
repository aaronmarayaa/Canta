import { Fragment, lazy, Suspense, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { BrushCleaning, ListMusic, Megaphone, Music2, Pin, Plus } from 'lucide-react'
import { formatDate, type PostKind, type Song, type StudyRepository } from '@/lib/study'
import { infinitePageSize, useInfiniteLoad } from '@/lib/use-load'
import { ArchivePostsDialog, PostForm } from './forms'
import { Button } from './ui/button'
import { EmptyState, InfiniteFooter, LoadState, Modal, type WorkspaceProps } from './workspace'

const PostActions = lazy(() => import('./post-actions'))
const feeds = [
  { kind: 'priority', label: 'Practice priorities', icon: ListMusic },
  { kind: 'announcement', label: 'Announcements', icon: Megaphone },
] as const

export default function Dashboard({ repository, profile, revision, onChange }: WorkspaceProps) {
  const [active, setActive] = useState<PostKind>('priority')
  const [compose, setCompose] = useState<PostKind | null>(null)
  const [clearing, setClearing] = useState<PostKind | null>(null)
  const tabs = useRef<Record<PostKind, HTMLButtonElement | null>>({ priority: null, announcement: null })
  const organizer = profile.role === 'organizer'
  const clearingFeed = feeds.find(({ kind }) => kind === clearing)

  function handleTabKey(event: KeyboardEvent<HTMLDivElement>) {
    let next: PostKind
    switch (event.key) {
      case 'Home': next = feeds[0].kind; break
      case 'End': next = feeds[1].kind; break
      case 'ArrowLeft':
      case 'ArrowRight': next = active === 'priority' ? 'announcement' : 'priority'; break
      default: return
    }
    event.preventDefault()
    setActive(next)
    tabs.current[next]?.focus()
  }

  return (
    <>
      <div className="dashboard-feed">
        <div role="tablist" aria-label="Dashboard posts" className="dashboard-tabs" onKeyDown={handleTabKey}>
          {feeds.map(({ kind, label, icon: Icon }) => <Button
            key={kind} type="button" variant="ghost" size="icon" role="tab"
            id={`dashboard-tab-${kind}`} aria-label={label} title={label}
            aria-selected={active === kind} aria-controls={`dashboard-panel-${kind}`}
            tabIndex={active === kind ? 0 : -1}
            ref={(button) => { tabs.current[kind] = button }} onClick={() => setActive(kind)}
          ><Icon aria-hidden="true" /></Button>)}
        </div>
        {feeds.map(({ kind, label }) => <div key={kind} id={`dashboard-panel-${kind}`} role="tabpanel" aria-labelledby={`dashboard-tab-${kind}`} hidden={active !== kind} tabIndex={0}>
          {active === kind && <>
            <PostFeed key={`${kind}:${revision}`} kind={kind} heading={label} repository={repository} organizer={organizer}
              onAdd={() => setCompose(kind)} onChange={onChange} />
            {organizer && <Button type="button" size="icon" variant="ghost" className="dashboard-clean" aria-label={`Clear ${label.toLowerCase()}`}
              title={`Clear ${label.toLowerCase()}`} onClick={() => setClearing(kind)}>
              <BrushCleaning className="size-5" aria-hidden="true" />
            </Button>}
          </>}
        </div>)}
      </div>
      {compose && <PostForm kind={compose} repository={repository} onClose={() => setCompose(null)} onSaved={() => { setCompose(null); onChange() }} />}
      {clearingFeed && <ArchivePostsDialog title={`Clear ${clearingFeed.label.toLowerCase()}?`}
        description={`This archives all ${clearingFeed.label.toLowerCase()}, including posts further down this feed.`}
        action={`Clear ${clearingFeed.label.toLowerCase()}`} onArchive={() => repository.archivePosts(clearingFeed.kind)}
        onClose={() => setClearing(null)} onSaved={() => { setClearing(null); onChange() }} />}
    </>
  )
}

function PostFeed({ kind, heading, repository, organizer, onAdd, onChange }: {
  kind: PostKind; heading: string; repository: StudyRepository; organizer: boolean; onAdd: () => void; onChange: () => void
}) {
  const posts = useInfiniteLoad((offset, signal) => repository.listPosts(kind, offset, infinitePageSize, signal))
  return <section className="surface post-feed" aria-labelledby={`${kind}-heading`}>
    <header className="surface-heading post-heading">
      <h1 id={`${kind}-heading`}>{heading}</h1>
      {organizer && <Button type="button" variant="outline" size="icon" className="post-add" aria-label={`Add ${kind}`} title={`Add ${kind}`} onClick={onAdd}><Plus aria-hidden="true" /></Button>}
    </header>
    {posts.items.length ? (
      <>
        <ul className="post-list">{posts.items.map((post) => <li key={post.id}>
          <article className="priority-history" data-post-color={post.color}>
            <header className="post-card-heading">
              <div className="post-card-meta">
                {post.pinnedAt && <span className="post-pinned" title="Pinned"><Pin size={14} aria-hidden="true" /><span className="sr-only">Pinned {kind}</span></span>}
                <time dateTime={post.createdAt}>{formatDate(post.createdAt)}</time>
              </div>
              <Suspense fallback={null}>
                <PostActions post={post} organizer={organizer} repository={repository} onChange={onChange} />
              </Suspense>
            </header>
            {post.title && <h2>{post.title}</h2>}
            {post.message && <p>{post.message}</p>}
            {post.songs.length > 0 && <PostSongs songs={post.songs} title={post.title} />}
          </article>
        </li>)}</ul>
        <InfiniteFooter {...posts} label="posts" />
      </>
    ) : posts.pending || posts.failed ? <LoadState failed={posts.failed} retry={posts.retry} loading="Loading posts…" /> :
      <EmptyState title={`No ${heading.toLowerCase()} yet.`} />}
  </section>
}

function songLink(id: string) {
  return `#study-files?piece=${encodeURIComponent(id)}`
}

function PostSongs({ songs, title }: { songs: Song[]; title: string | null }) {
  const row = useRef<HTMLDivElement>(null)
  const line = useRef<HTMLDivElement>(null)
  const [overflows, setOverflows] = useState(false)
  const [open, setOpen] = useState(false)

  useLayoutEffect(() => {
    const container = row.current
    const summary = line.current
    if (!container || !summary) return
    const measure = () => setOverflows(summary.scrollWidth > container.clientWidth)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(container)
    return () => observer.disconnect()
  }, [songs])

  return <>
    <div className="post-song-preview" role="group" aria-label="Songs to practice">
      <Music2 className="post-song-icon" size={16} aria-hidden="true" />
      <div className="post-song-content" ref={row}>
        <div className="post-song-line" ref={line}>
          {overflows ? songs.map((song) => song.title).join(' · ') : songs.map((song, index) => <Fragment key={song.id}>
            {index > 0 && ' · '}
            <a href={songLink(song.id)}>{song.title}</a>
          </Fragment>)}
        </div>
        {overflows && <button type="button" className="post-song-more text-link" aria-label="See more songs" aria-haspopup="dialog" onClick={() => setOpen(true)}>See more</button>}
      </div>
    </div>
    {open && <Modal title="Songs to practice" description={title ?? undefined} onClose={() => setOpen(false)}>
      <ul className="post-song-list">{songs.map((song) => <li key={song.id}>
        <a href={songLink(song.id)} className="inline-link" onClick={() => setOpen(false)}><Music2 size={16} aria-hidden="true" />{song.title}</a>
      </li>)}</ul>
    </Modal>}
  </>
}
