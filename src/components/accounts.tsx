import { useState, type FormEvent } from 'react'
import { Archive, ArchiveRestore, EllipsisVertical, KeyRound, Plus, Search, SquarePen } from 'lucide-react'
import { DropdownMenu } from 'radix-ui'
import { getSupabaseClient } from '@/lib/supabase'
import { groupName, groups, pageOf, type GroupId, type Profile } from '@/lib/study'
import { infinitePageSize, useDebounced, useInfiniteLoad } from '@/lib/use-load'
import { useSave } from '@/lib/use-save'
import { EmptyState, FormActions, InfiniteFooter, Modal } from './workspace'
import { Button } from './ui/button'

type Account = {
  id: string; email: string; display_name: string; role: Profile['role'] | null
  group_id: GroupId | null; is_admin: boolean; status: 'active' | 'archived' | 'pending'
}
type Dialog = { action: 'create' } | { action: 'edit' | 'password' | 'archive' | 'restore'; account: Account }
const titles = { create: 'Add account', edit: 'Edit account', password: 'Change password', archive: 'Archive account', restore: 'Restore account' }
const messages = { create: 'Account created.', edit: 'Account updated.', password: 'Password updated.', archive: 'Account archived.', restore: 'Account restored.' }

export default function Accounts({ userId, onProfileChange }: { userId: string; onProfileChange?: () => void }) {
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('all')
  const [revision, setRevision] = useState(0)
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [notice, setNotice] = useState('')
  const term = useDebounced(search.trim())
  const open = (next: Dialog) => { setNotice(''); setDialog(next) }
  return <section className="surface" aria-labelledby="accounts-title">
    <header className="surface-heading library-heading">
      <div className="library-title-row"><h1 id="accounts-title">Accounts</h1>
        <Button size="icon" variant="outline" aria-label="Add account" title="Add account" onClick={() => open({ action: 'create' })}><Plus /></Button>
      </div>
      <div className="account-filters">
        <label className="search-field"><Search size={17} aria-hidden="true" /><input type="search" aria-label="Search accounts by name or email" placeholder="Search name or email" value={search} maxLength={254} onChange={event => setSearch(event.target.value)} /></label>
        <select aria-label="Account status" value={status} onChange={event => setStatus(event.target.value)}>
          <option value="all">All accounts</option><option value="active">Active</option><option value="pending">Pending</option><option value="archived">Archived</option>
        </select>
      </div>
      {notice && <p role="status">{notice}</p>}
    </header>
    <AccountList key={JSON.stringify([term, status, revision])} userId={userId} search={term} status={status} open={open} />
    {dialog && <AccountDialog dialog={dialog} onClose={() => setDialog(null)} onSaved={() => {
      setNotice(messages[dialog.action]); setDialog(null); setRevision(value => value + 1)
      if (dialog.action === 'edit' && dialog.account.id === userId) onProfileChange?.()
    }} />}
  </section>
}

function AccountList({ userId, search, status, open }: { userId: string; search: string; status: string; open: (dialog: Dialog) => void }) {
  const page = useInfiniteLoad<Account>(async (offset, signal) => {
    const db = await getSupabaseClient()
    const result = await db.rpc('canta_admin_accounts', { p_search: search, p_status: status, p_offset: offset }).abortSignal(signal)
    if (result.error || !Array.isArray(result.data)) throw new Error('Could not load accounts.')
    return pageOf<Account>(result.data, infinitePageSize)
  })
  return <>
    <ul className="accounts-list">{page.items.map(account => <li key={account.id}>
      <div className="account-identity">
        <strong>{account.display_name}{account.id === userId && <small> (you)</small>}</strong>
        <span>{account.email}</span>
        <small>{account.is_admin ? 'Admin' : account.role === 'organizer' ? 'Organizer' : account.role ? groupName(account.group_id) : 'Awaiting assignment'} · {account.status}</small>
      </div>
      {(!account.is_admin || account.id === userId) && <DropdownMenu.Root modal={false}>
        <DropdownMenu.Trigger asChild><Button size="icon" variant="ghost" aria-label={`Actions for ${account.email}`} title="Account actions"><EllipsisVertical /></Button></DropdownMenu.Trigger>
        <DropdownMenu.Portal><DropdownMenu.Content className="post-menu" align="end" sideOffset={4} collisionPadding={10}>
          <DropdownMenu.Item className="post-menu-item" onSelect={() => open({ action: 'edit', account })}><SquarePen size={17} /> Edit account</DropdownMenu.Item>
          <DropdownMenu.Item className="post-menu-item" onSelect={() => open({ action: 'password', account })}><KeyRound size={17} /> Change password</DropdownMenu.Item>
          {!account.is_admin && (account.status === 'archived'
            ? <DropdownMenu.Item className="post-menu-item" onSelect={() => open({ action: 'restore', account })}><ArchiveRestore size={17} /> Restore account</DropdownMenu.Item>
            : <DropdownMenu.Item className="post-menu-item" onSelect={() => open({ action: 'archive', account })}><Archive size={17} /> Archive account</DropdownMenu.Item>)}
        </DropdownMenu.Content></DropdownMenu.Portal>
      </DropdownMenu.Root>}
    </li>)}</ul>
    {!page.items.length && !page.pending && !page.failed && <EmptyState title="No accounts match this view." />}
    <InfiniteFooter {...page} label="accounts" />
  </>
}

function AccountDialog({ dialog, onClose, onSaved }: { dialog: Dialog; onClose: () => void; onSaved: () => void }) {
  const { action } = dialog
  const account = 'account' in dialog ? dialog.account : null
  const [role, setRole] = useState(account?.role ?? 'member')
  const save = useSave(onSaved)
  const showProfile = action === 'create' || action === 'edit'
  const showPassword = action === 'password' || action === 'create'

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    void save.run(async () => {
      const body: Record<string, unknown> = { action, id: account?.id }
      if (showProfile) Object.assign(body, { name: fields.get('name'), email: fields.get('email'), role, group: role === 'member' ? fields.get('group') : null })
      if (showPassword) {
        if (fields.get('password') !== fields.get('confirm')) throw new Error('The passwords must match.')
        body.password = fields.get('password')
      }
      const db = await getSupabaseClient()
      const result = await db.functions.invoke('canta-admin-accounts', { body })
      if (result.error || result.data?.saved !== true) {
        const detail = await result.response?.json().catch(() => null)
        throw new Error(typeof detail?.error === 'string' ? detail.error : 'Could not save this account. Check your connection and try again.')
      }
    })
  }
  return <Modal title={titles[action]} description={account?.email} onClose={onClose} busy={save.busy}>
    <form className="dialog-form" onSubmit={submit}>
      <fieldset className="form-fieldset" disabled={save.busy}>
        {showProfile && <>
          <label>Full name<input name="name" autoComplete="off" defaultValue={account?.display_name} maxLength={100} required /></label>
          <label>Sign-in email<input name="email" type="email" autoComplete="off" defaultValue={account?.email} maxLength={254} required /></label>
          {account?.is_admin ? <p>Role · Admin</p> : <label>Role<select value={role} onChange={event => setRole(event.target.value as Profile['role'])}><option value="member">Member</option><option value="organizer">Organizer</option></select></label>}
          {role === 'member' && <label>Choir group<select name="group" defaultValue={account?.group_id ?? ''} required>
            <option value="" disabled>Choose a group</option>{groups.map(group => <option key={group.id} value={group.id}>{group.name}</option>)}
          </select></label>}
        </>}
        {showPassword && <>
          <label>New password<input type="password" name="password" autoComplete="new-password" minLength={8} required /></label>
          <label>Confirm password<input type="password" name="confirm" autoComplete="new-password" minLength={8} required /></label>
        </>}
        {action === 'archive' && <p>This person will lose access to Canta. Their posts and practice logs will stay available.</p>}
        {action === 'restore' && <p>This person will be able to sign in again with their existing account.</p>}
      </fieldset>
      <FormActions {...save} action={action === 'edit' ? 'Save changes' : titles[action]} pending="Saving…" onClose={onClose} destructive={action === 'archive'} />
    </form>
  </Modal>
}
