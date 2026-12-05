import { useState, type FormEvent } from 'react'
import { Archive, ArchiveRestore, EllipsisVertical, KeyRound, Plus, Search, SquarePen } from 'lucide-react'
import { DropdownMenu } from 'radix-ui'
import { getSupabaseClient } from '@/lib/supabase'
import { groupName, pageOf, type AccessLevel, type ChoirDirectory, type GroupId } from '@/lib/study'
import { useChoirDirectory } from '@/lib/choir-directory'
import { infinitePageSize, useDebounced, useInfiniteLoad } from '@/lib/use-load'
import { useSave } from '@/lib/use-save'
import { EmptyState, FormActions, InfiniteFooter, Modal } from './workspace'
import { Button } from './ui/button'
import { PasswordField } from './ui/password-field'

type Account = {
  id: string; username: string | null; email: string | null; display_name: string; role: string | null
  group_id: GroupId | null; is_admin: boolean; status: 'active' | 'archived' | 'pending'
}
type Dialog = { action: 'create' } | { action: 'edit' | 'password' | 'archive' | 'restore'; account: Account }
const titles = { create: 'Add account', edit: 'Edit account', password: 'Change password', archive: 'Archive account', restore: 'Restore account' }
const messages = { create: 'Account created.', edit: 'Account updated.', password: 'Password updated.', archive: 'Account archived.', restore: 'Account restored.' }

type DirectoryKind = 'group' | 'role'

export default function Accounts({ userId, onProfileChange, onDirectoryChange }: {
  userId: string; onProfileChange?: () => void; onDirectoryChange: (directory: ChoirDirectory) => void
}) {
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('all')
  const [revision, setRevision] = useState(0)
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [notice, setNotice] = useState('')
  const [adding, setAdding] = useState<DirectoryKind | null>(null)
  const term = useDebounced(search.trim())
  const open = (next: Dialog) => { setNotice(''); setDialog(next) }
  return <section className="surface" aria-labelledby="accounts-title">
    <header className="surface-heading library-heading">
      <div className="library-title-row"><h1 id="accounts-title">Accounts</h1>
        <div className="account-create">
          <Button variant="outline" onClick={() => { setNotice(''); setAdding('group') }}>Add choir group</Button>
          <Button variant="outline" onClick={() => { setNotice(''); setAdding('role') }}>Add role</Button>
          <Button size="icon" variant="outline" aria-label="Add account" title="Add account" onClick={() => open({ action: 'create' })}><Plus /></Button>
        </div>
      </div>
      <div className="account-filters">
        <label className="search-field"><Search size={17} aria-hidden="true" /><input type="search" aria-label="Search accounts by name, username, or email" placeholder="Search accounts" value={search} maxLength={254} onChange={event => setSearch(event.target.value)} /></label>
        <select aria-label="Account status" value={status} onChange={event => setStatus(event.target.value)}>
          <option value="all">All accounts</option><option value="active">Active</option><option value="pending">Pending</option><option value="archived">Archived</option>
        </select>
      </div>
      {notice && <p role="status">{notice}</p>}
    </header>
    <AccountList key={JSON.stringify([term, status, revision])} userId={userId} search={term} status={status} open={open} />
    {adding && <DirectoryDialog kind={adding} onClose={() => setAdding(null)} onSaved={(directory, name) => {
      onDirectoryChange(directory); setAdding(null); setNotice(`${name} added.`)
    }} />}
    {dialog && <AccountDialog dialog={dialog} onClose={() => setDialog(null)} onSaved={() => {
      setNotice(messages[dialog.action]); setDialog(null); setRevision(value => value + 1)
      if (dialog.action === 'edit' && dialog.account.id === userId) onProfileChange?.()
    }} />}
  </section>
}

function AccountList({ userId, search, status, open }: { userId: string; search: string; status: string; open: (dialog: Dialog) => void }) {
  const { roles, groups } = useChoirDirectory()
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
        {account.username && <span>{account.username}</span>}
        {account.email && <span>{account.email}</span>}
        <small>{account.is_admin ? 'Admin' : roles.find(role => role.id === account.role)?.name ?? 'Awaiting assignment'}{account.role && account.group_id && ` · ${groupName(account.group_id, groups)}`} · {account.status}</small>
      </div>
      {(!account.is_admin || account.id === userId) && <DropdownMenu.Root modal={false}>
        <DropdownMenu.Trigger asChild><Button size="icon" variant="ghost" aria-label={`Actions for ${account.username ?? account.email ?? account.display_name}`} title="Account actions"><EllipsisVertical /></Button></DropdownMenu.Trigger>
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
  const { roles, groups } = useChoirDirectory()
  const requiresGroup = roles.find(choice => choice.id === role)?.access_level === 'member'
  const save = useSave(onSaved)
  const showProfile = action === 'create' || action === 'edit'
  const showPassword = action === 'password' || action === 'create'

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    void save.run(async () => {
      const body: Record<string, unknown> = { action, id: account?.id }
      if (showProfile) Object.assign(body, { name: fields.get('name'), username: fields.get('username'), email: fields.get('email'), role, group: requiresGroup ? fields.get('group') : null })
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
  return <Modal title={titles[action]} description={account?.username ?? account?.email ?? undefined} onClose={onClose} busy={save.busy}>
    <form className="dialog-form" onSubmit={submit}>
      <fieldset className="form-fieldset" disabled={save.busy}>
        {showProfile && <>
          <label>Full name<input name="name" autoComplete="off" defaultValue={account?.display_name} maxLength={100} required /></label>
          <label>Username<input name="username" placeholder="Enter a username" autoComplete="off" autoCapitalize="none" spellCheck={false}
            defaultValue={account?.username ?? ''} required={action === 'create' || Boolean(account?.username)}
            minLength={3} maxLength={32} pattern="[a-zA-Z0-9][a-zA-Z0-9._\-]{2,31}"
            title="Use 3–32 letters, numbers, periods, underscores, or hyphens. Start with a letter or number." /></label>
          <label>Recovery email (optional)<input name="email" type="email" autoComplete="off" defaultValue={account?.email ?? ''} maxLength={254} /></label>
          {account?.is_admin ? <p>Role · Admin</p> : <label>Role<select value={role} onChange={event => setRole(event.target.value)}>{roles.map(choice => <option key={choice.id} value={choice.id}>{choice.name}</option>)}</select></label>}
          {requiresGroup && <label>Choir group<select name="group" defaultValue={account?.group_id ?? ''} required>
            <option value="" disabled>Choose a group</option>{groups.map(group => <option key={group.id} value={group.id}>{group.name}</option>)}
          </select></label>}
        </>}
        {showPassword && <>
          <PasswordField label="New password" name="password" placeholder="Enter a new password" autoComplete="new-password" minLength={8} required />
          <PasswordField label="Confirm password" name="confirm" placeholder="Confirm the new password" autoComplete="new-password" minLength={8} required />
        </>}
        {action === 'archive' && <p>This person will lose access to Canta. Their posts and practice logs will stay available.</p>}
        {action === 'restore' && <p>This person will be able to sign in again with their existing account.</p>}
      </fieldset>
      <FormActions {...save} action={action === 'edit' ? 'Save changes' : titles[action]} pending="Saving…" onClose={onClose} destructive={action === 'archive'} />
    </form>
  </Modal>
}

function DirectoryDialog({ kind, onClose, onSaved }: {
  kind: DirectoryKind; onClose: () => void; onSaved: (directory: ChoirDirectory, name: string) => void
}) {
  const directory = useChoirDirectory()
  const [access, setAccess] = useState<AccessLevel>('member')
  const save = useSave()
  const label = kind === 'role' ? 'role' : 'choir group'

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const name = String(new FormData(event.currentTarget).get('name') ?? '').trim()
    void save.run(async () => {
      if (!name) throw new Error(`Enter a ${label} name.`)
      if (kind === 'role' && name.toLowerCase() === 'admin') throw new Error('Admin is reserved for account administrators.')
      const db = await getSupabaseClient()
      const result = kind === 'role'
        ? await db.from('canta_roles').insert({ name, access_level: access }).select('id,name,access_level').single()
        : await db.from('canta_groups').insert({ name }).select('id,name').single()
      if (result.error?.code === '23505') throw new Error(`A ${label} with this name already exists.`)
      if (result.error || !result.data) throw new Error(`Could not add the ${label}. Try again.`)
      const { id, name: savedName } = result.data
      const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name)
      const updated = kind === 'group'
        ? { ...directory, groups: [...directory.groups, { id, name: savedName }].sort(byName) }
        : { ...directory, roles: [...directory.roles, { id, name: savedName, access_level: access }].sort(byName) }
      onSaved(updated, savedName)
    })
  }
  return <Modal title={`Add ${label}`} busy={save.busy} onClose={onClose}>
    <form className="dialog-form" onSubmit={submit}>
      <fieldset className="form-fieldset" disabled={save.busy}>
        <label>{kind === 'role' ? 'Role name' : 'Choir group name'}<input name="name" required maxLength={100} autoComplete="off" /></label>
        {kind === 'role' && <>
          <label>Access level<select value={access} onChange={event => setAccess(event.target.value as AccessLevel)}>
            <option value="member">Member</option><option value="organizer">Organizer</option>
          </select></label>
          <p className="muted">{access === 'member' ? 'Can study shared songs and log practice for their assigned choir group.' : 'Can manage posts and study files, and view or log practice for every choir group.'}</p>
        </>}
      </fieldset>
      <FormActions {...save} action={`Add ${label}`} pending="Saving…" onClose={onClose} />
    </form>
  </Modal>
}
