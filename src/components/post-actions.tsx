import { useState, type FormEvent } from 'react'
import { Archive, EllipsisVertical, Info, Palette, Pin, PinOff, SquarePen } from 'lucide-react'
import { DropdownMenu } from 'radix-ui'
import { formatDate, postColors, type DashboardPost, type PostColor, type StudyRepository } from '@/lib/study'
import { useLoad } from '@/lib/use-load'
import { useSave } from '@/lib/use-save'
import { ArchivePostsDialog, PostForm } from './forms'
import { Button } from './ui/button'
import { EmptyState, FormActions, LoadState, Modal } from './workspace'

type PostAction = 'edit' | 'color' | 'details' | 'archive'

export default function PostActions({ post, organizer, repository, onChange }: {
  post: DashboardPost; organizer: boolean; repository: StudyRepository; onChange: () => void
}) {
  const [action, setAction] = useState<PostAction | null>(null)
  const pin = useSave(onChange)
  const label = post.title ?? post.songs[0]?.title ?? (post.kind === 'priority' ? 'practice priority' : 'announcement')
  const close = () => setAction(null)
  const saved = () => { close(); onChange() }

  return <div className="post-action-control">
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild>
        <Button type="button" size="icon" variant="ghost" className="post-action-trigger" aria-label={`More actions for ${label}`} title="More actions" disabled={pin.busy}>
          <EllipsisVertical className="size-5" aria-hidden="true" />
        </Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content className="post-menu" align="end" sideOffset={4} collisionPadding={10}>
          {organizer && <>
            <DropdownMenu.Item className="post-menu-item" onSelect={() => setAction('edit')}><SquarePen size={17} aria-hidden="true" /> Edit</DropdownMenu.Item>
            <DropdownMenu.Item className="post-menu-item" onSelect={() => void pin.run(() => repository.changePost(post.id, { action: 'pin', pinned: !post.pinnedAt }))}>
              {post.pinnedAt ? <PinOff size={17} aria-hidden="true" /> : <Pin size={17} aria-hidden="true" />}{post.pinnedAt ? 'Unpin' : 'Pin'}
            </DropdownMenu.Item>
            <DropdownMenu.Item className="post-menu-item" onSelect={() => setAction('color')}><Palette size={17} aria-hidden="true" /> Color</DropdownMenu.Item>
          </>}
          <DropdownMenu.Item className="post-menu-item" onSelect={() => setAction('details')}><Info size={17} aria-hidden="true" /> Details</DropdownMenu.Item>
          {organizer && <DropdownMenu.Item className="post-menu-item" onSelect={() => setAction('archive')}><Archive size={17} aria-hidden="true" /> Archive</DropdownMenu.Item>}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
    {pin.error && <p className="form-error post-action-error" role="alert">{pin.error}</p>}
    {action === 'edit' && <PostForm kind={post.kind} post={post} repository={repository} onClose={close} onSaved={saved} />}
    {action === 'color' && <PostColorDialog post={post} repository={repository} onClose={close} onSaved={saved} />}
    {action === 'details' && <PostDetailsDialog post={post} repository={repository} onClose={close} />}
    {action === 'archive' && <ArchivePostsDialog title={`Archive ${post.kind}?`} description={`This ${post.kind} will be removed from the dashboard.`} action={`Archive ${post.kind}`}
      onArchive={() => repository.changePost(post.id, { action: 'archive' })} onClose={close} onSaved={saved} />}
  </div>
}

function PostColorDialog({ post, repository, onClose, onSaved }: { post: DashboardPost; repository: StudyRepository; onClose: () => void; onSaved: () => void }) {
  const [color, setColor] = useState<PostColor>(post.color)
  const save = useSave(onSaved)

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void save.run(() => repository.changePost(post.id, { action: 'color', color }))
  }

  return <Modal title="Post color" busy={save.busy} onClose={onClose}>
    <form className="dialog-form" onSubmit={submit}>
      <fieldset className="post-color-options" aria-label="Post color" disabled={save.busy}>
        {postColors.map((choice) => <label key={choice} className="post-color-option" data-post-color={choice}>
          <input type="radio" name="post-color" value={choice} checked={color === choice} onChange={() => setColor(choice)} />
          <span>{choice}</span>
        </label>)}
      </fieldset>
      <FormActions {...save} action="Save color" pending="Saving…" onClose={onClose} />
    </form>
  </Modal>
}

function PostDetailsDialog({ post, repository, onClose }: { post: DashboardPost; repository: StudyRepository; onClose: () => void }) {
  const details = useLoad(post.id, (signal) => repository.postDetails(post.id, signal))
  return <Modal title="Post details" description={post.title ?? undefined} onClose={onClose}>
    {details.result.status !== 'ready' ? <LoadState failed={details.result.status === 'error'} retry={details.retry} /> : details.result.data ? (
      <dl className="library-details">
        <dt>Created</dt><dd>{formatDate(details.result.data.createdAt, { dateStyle: 'medium', timeStyle: 'short' })}</dd>
        <dt>Created by</dt><dd>{details.result.data.creatorName ?? 'Unknown'}</dd>
      </dl>
    ) : <EmptyState title="This post is no longer available." />}
  </Modal>
}
