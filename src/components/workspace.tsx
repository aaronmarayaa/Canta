import { useEffect, useEffectEvent, useId, useRef, type ReactNode, type RefObject } from 'react'
import { LoaderCircle, X } from 'lucide-react'
import { Button } from './ui/button'
import type { Profile, StudyRepository } from '@/lib/study'

export type WorkspaceProps = { repository: StudyRepository; profile: Profile; revision: number; onChange: () => void }

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="empty-state"><p>{title}</p>{children && <div>{children}</div>}</div>
}

export function LoadState({ failed, retry, loading = 'Loading…' }: { failed: boolean; retry: () => void; loading?: string }) {
  if (!failed) return <div className="empty-state muted" role="status">{loading}</div>
  return <EmptyState title="This section could not load."><Button variant="outline" onClick={retry}>Try again</Button></EmptyState>
}

export function Modal({ title, description, children, onClose, busy, wide, className = '', headerActions }: {
  title: string; description?: string; children: ReactNode; onClose: () => void; busy?: boolean; wide?: boolean; className?: string; headerActions?: ReactNode
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const descriptionId = `${titleId}-description`
  useEffect(() => { if (!dialog.current?.open) dialog.current?.showModal() }, [])

  return (
    <dialog
      className={`modal${wide ? ' modal-wide' : ''}${className ? ` ${className}` : ''}`}
      ref={dialog}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      onCancel={(event) => {
        if (event.target !== event.currentTarget) return
        event.preventDefault()
        if (!busy) onClose()
      }}
    >
      <header className="modal-header">
        <div><h2 id={titleId}>{title}</h2>{description && <p id={descriptionId}>{description}</p>}</div>
        {headerActions}
        <Button variant="ghost" size="icon" aria-label="Close dialog" disabled={busy} onClick={onClose}><X /></Button>
      </header>
      {children}
    </dialog>
  )
}

export function FormActions({ busy, error, action, pending, onClose, destructive }: {
  busy: boolean; error: string; action: string; pending: string; onClose: () => void; destructive?: boolean
}) {
  return (
    <>
      {error && <p className="form-error" role="alert">{error}</p>}
      <footer className="form-actions">
        <Button type="button" variant="outline" disabled={busy} onClick={onClose}>Cancel</Button>
        <Button type="submit" variant={destructive ? 'destructive' : 'default'} disabled={busy}>{busy ? pending : action}</Button>
      </footer>
    </>
  )
}

export function InfiniteFooter({ pending, failed, hasMore, loadMore, retry, label, scrollRoot }: {
  pending: boolean; failed: boolean; hasMore: boolean; loadMore: () => void; retry: () => void; label: string
  scrollRoot?: RefObject<HTMLElement | null>
}) {
  const sentinel = useRef<HTMLDivElement>(null)
  const requestMore = useEffectEvent(loadMore)
  useEffect(() => {
    if (pending || failed || !hasMore || !sentinel.current || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) requestMore()
    }, { root: scrollRoot?.current })
    observer.observe(sentinel.current)
    return () => observer.disconnect()
  }, [pending, failed, hasMore, scrollRoot])

  if (!pending && !failed && !hasMore) return null
  return <div ref={sentinel} className="infinite-footer">
    {pending ? <span role="status"><LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" /> Loading more {label}…</span> :
      failed ? <><p role="alert">Could not load more {label}.</p><Button variant="outline" onClick={retry}>Try again</Button></> :
      <Button variant="ghost" onClick={loadMore}>Load more {label}</Button>}
  </div>
}
