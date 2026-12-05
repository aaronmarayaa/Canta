import { lazy, Suspense, useEffect, useRef, useState, type FormEvent } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { BookOpen, CalendarDays, ChevronDown, LayoutDashboard, LogOut, Users, UsersRound } from 'lucide-react'
import clef from '@/assets/treble-clef.png'
import { AudioPlayerDock } from '@/components/audio-player'
import { Button } from '@/components/ui/button'
import { AudioPlayerContext, createAudioPlayer } from '@/lib/audio-player'
import { getSupabaseClient, isSupabaseConfigured } from '@/lib/supabase'
import { createStudyApi, readProfile } from '@/lib/study-api'
import { groupName, groups, type GroupId, type Profile, type StudyRepository } from '@/lib/study'
import { useLoad } from '@/lib/use-load'
import Dashboard from '@/components/dashboard'

const Library = lazy(() => import('@/components/library'))
const Practice = lazy(() => import('@/components/practice'))
const Accounts = lazy(() => import('@/components/accounts'))
const Demo = import.meta.env.DEV ? lazy(() => import('@/components/demo-workspace')) : null

const navigation = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'study-files', label: 'Study files', icon: BookOpen },
  { id: 'practice', label: 'Practice', icon: CalendarDays },
  { id: 'accounts', label: 'Accounts', icon: UsersRound },
] as const

function getRoute(isAdmin = false) {
  const hash = window.location.hash
  const [route, parameters] = hash.slice(1).split('?')
  const section = navigation.find(({ id }) => id === route && (id !== 'accounts' || isAdmin)) ?? navigation[0]
  const query = new URLSearchParams(parameters)
  return { hash, section, piece: query.get('piece'), folder: query.get('folder'), file: query.get('file'), session: query.get('session') }
}

function readStudyLocation(key: string) {
  try {
    const location = sessionStorage.getItem(key)
    if (location?.startsWith('#study-files?')) return location
  } catch {
    // Navigation still works in memory when session storage is unavailable.
  }
  return '#study-files'
}

function Brand() {
  return <a href="#dashboard" className="brand"><span className="brand-mark"><img src={clef} alt="" width="454" height="550" /></span>
    <span><strong>Canta</strong><small>Music Study App</small></span></a>
}

function PianoKeyboard() {
  return <div className="piano-keyboard" aria-hidden="true">
    {[true, true, false, true, true, true, false].map((raised, key) => <span key={key}>
      {raised && <i />}
    </span>)}
  </div>
}

export function Workspace({ profile, repository, userId, demo, onRole, onProfileChange, onExit }: {
  profile: Profile; repository: StudyRepository; userId?: string; demo?: boolean; onRole?: (group: GroupId | null) => void; onProfileChange?: () => void; onExit: () => void
}) {
  const studyLocationKey = `canta-study-location:${userId ?? 'demo'}`
  const [{ route, studyLocation }, setNavigation] = useState(() => {
    const route = getRoute(profile.isAdmin)
    return { route, studyLocation: route.section.id === 'study-files' ? route.hash : readStudyLocation(studyLocationKey) }
  })
  const [revision, setRevision] = useState(0)
  const [audioPlayer] = useState(createAudioPlayer)

  useEffect(() => {
    const update = () => {
      const route = getRoute(profile.isAdmin)
      setNavigation((previous) => ({ route, studyLocation: route.section.id === 'study-files' ? route.hash : previous.studyLocation }))
      document.getElementById('main-content')?.focus({ preventScroll: true })
      window.scrollTo(0, 0)
    }
    window.addEventListener('hashchange', update)
    return () => window.removeEventListener('hashchange', update)
  }, [profile.isAdmin])

  useEffect(() => {
    try {
      sessionStorage.setItem(studyLocationKey, studyLocation)
    } catch {
      // The current workspace already has the location in memory.
    }
  }, [studyLocation, studyLocationKey])

  const shared = { profile, repository, revision, onChange: () => setRevision((value) => value + 1) }
  return <AudioPlayerContext value={audioPlayer}>
    <div className="app-shell">
      <a className="skip-link" href="#main-content" onClick={(event) => { event.preventDefault(); document.getElementById('main-content')?.focus() }}>Skip to content</a>
      <header className="workspace-header">
        <div className="workspace-bar">
          <Brand />
          <div className="workspace-account">
            {demo ? <label className="role-select"><Users size={16} /><select aria-label="Demo role" value={profile.groupId ?? 'organizer'} onChange={(event) => onRole?.(event.target.value === 'organizer' ? null : event.target.value as GroupId)}>
              <option value="organizer">Demo organizer</option>{groups.map((group) => <option key={group.id} value={group.id}>{group.name} demo</option>)}
            </select><ChevronDown size={14} /></label> : <div className="workspace-identity">
              <strong>{profile.name}</strong><small>{profile.isAdmin ? 'Admin' : profile.role === 'organizer' ? 'Organizer' : groupName(profile.groupId)}</small>
            </div>}
            <Button variant="ghost" size="icon" className="exit-button" onClick={onExit} aria-label={demo ? 'Exit demo' : 'Sign out'} title={demo ? 'Exit demo' : 'Sign out'}><LogOut /></Button>
          </div>
        </div>
        <nav className="navigation" data-admin={profile.isAdmin || undefined} aria-label="Main navigation">
          {navigation.filter(({ id }) => id !== 'accounts' || profile.isAdmin).map(({ id, label, icon: Icon }) => {
            const current = route.section.id === id
            const href = id === 'study-files' && !current ? studyLocation : `#${id}`
            return <a href={href} key={id} aria-current={current ? 'page' : undefined}><Icon size={19} /><span>{label}</span></a>
          })}
        </nav>
      </header>
      <main className="workspace-main" id="main-content" tabIndex={-1}>
        <Suspense fallback={<p className="route-loading" role="status">Loading {route.section.label.toLowerCase()}…</p>}>
          {route.section.id === 'accounts' && profile.isAdmin && userId ? <Accounts userId={userId} onProfileChange={onProfileChange} /> :
            route.section.id === 'study-files' ? <Library {...shared} piece={route.piece} folderId={route.folder} fileId={route.file} /> : route.section.id === 'practice' ? <Practice key={`${profile.groupId ?? 'organizer'}:${route.session ?? ''}`} {...shared} session={route.session} /> : <Dashboard key={profile.groupId ?? 'organizer'} {...shared} />}
        </Suspense>
      </main>
      <AudioPlayerDock />
    </div>
  </AudioPlayerContext>
}

type AuthState = { status: 'loading' | 'error' } | { status: 'ready'; db: SupabaseClient; userId: string | null }
type AuthForm = 'sign-in' | 'register' | 'forgot-password' | 'reset-password'

const authFormLabels: Record<AuthForm, { heading: string; submit: string; pending: string }> = {
  'sign-in': { heading: 'Sign in to Canta', submit: 'Sign in', pending: 'Signing in…' },
  register: { heading: 'Create your account', submit: 'Create account', pending: 'Creating account…' },
  'forgot-password': { heading: 'Forgot your password?', submit: 'Send reset link', pending: 'Sending…' },
  'reset-password': { heading: 'Set a new password', submit: 'Save new password', pending: 'Saving…' },
}

const registrationErrors = new Map([
  ['weak_password', 'Choose a stronger password and try again.'],
  ['signup_disabled', 'Registration is closed. Contact the Canta organizer to get an account.'],
  ['over_email_send_rate_limit', 'Too many confirmation emails were requested. Wait and try again.'],
  ['over_request_rate_limit', 'Too many requests. Wait and try again.'],
  ['email_address_not_authorized', 'Canta could not send a confirmation email to this address. Contact the organizer.'],
  ['email_address_invalid', 'Enter a valid email address and try again.'],
])

const passwordResetErrors = new Map([
  ['weak_password', 'Choose a stronger password and try again.'],
  ['same_password', 'Choose a password different from your current one.'],
  ['over_email_send_rate_limit', 'Too many emails were requested. Wait a few minutes and try again.'],
  ['over_request_rate_limit', 'Too many requests. Wait a few minutes and try again.'],
  ['email_address_not_authorized', 'Canta could not send a reset email to this address. Check your Supabase email settings.'],
])

function LiveWorkspace({ onDemo }: { onDemo?: () => void }) {
  const [auth, setAuth] = useState<AuthState>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const [error, setError] = useState(() => new URLSearchParams(location.hash.slice(1)).get('error_code') === 'otp_expired'
    ? 'This email link has expired or was already used. Request a new link.' : '')
  const [busy, setBusy] = useState(false)
  const [form, setForm] = useState<AuthForm>(() => new URLSearchParams(location.hash.slice(1)).get('type') === 'recovery' ? 'reset-password' : 'sign-in')
  const [email, setEmail] = useState('')
  const [notice, setNotice] = useState('')
  const [recoveryUserId, setRecoveryUserId] = useState<string | null>(null)
  const authHeading = useRef<HTMLHeadingElement>(null)
  const userId = auth.status === 'ready' ? auth.userId : null
  const workspaceUserId = form === 'sign-in' ? userId : null
  const profile = useLoad(workspaceUserId ?? '', () => workspaceUserId ? readProfile(workspaceUserId) : Promise.resolve(null))
  const registering = form === 'register'
  const requestingReset = form === 'forgot-password'
  const resetting = form === 'reset-password'
  const hasRecoverySession = recoveryUserId !== null && recoveryUserId === userId
  const labels = authFormLabels[form]

  useEffect(() => {
    if (!isSupabaseConfigured) return
    let active = true
    let unsubscribe: (() => void) | undefined
    getSupabaseClient().then((db) => {
      if (!active) return
      const { data } = db.auth.onAuthStateChange((event, session) => {
        if (!active) return
        const nextUserId = session?.user.id ?? null
        setAuth({ status: 'ready', db, userId: nextUserId })
        if (event === 'PASSWORD_RECOVERY' && session) {
          setRecoveryUserId(nextUserId)
          setForm('reset-password')
          setEmail(session.user.email ?? '')
          setError('')
          setNotice('')
        } else {
          setRecoveryUserId((previous) => previous === nextUserId ? previous : null)
        }
      })
      unsubscribe = () => data.subscription.unsubscribe()
    }).catch(() => { if (active) setAuth({ status: 'error' }) })
    return () => { active = false; unsubscribe?.() }
  }, [attempt])

  function switchForm(next: AuthForm, message = '') {
    setError('')
    setNotice(message)
    setForm(next)
    if (next !== 'reset-password') setRecoveryUserId(null)
    if (new URLSearchParams(location.hash.slice(1)).has('error_code')) {
      history.replaceState(history.state, '', `${location.pathname}${location.search}`)
    }
    authHeading.current?.focus()
  }

  async function submitAuth(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (auth.status !== 'ready' || busy || (resetting && !hasRecoverySession)) return
    const values = new FormData(event.currentTarget)
    const credentials = { email: String(values.get('email') ?? '').trim(), password: String(values.get('password') ?? '') }
    const displayName = String(values.get('display-name') ?? '').trim()
    const requestedGroup = groups.find(({ id }) => id === values.get('requested-group'))

    if (registering) {
      if (!displayName || !requestedGroup) {
        setError('Enter your name and choose a choir group.')
        return
      }
    }
    if ((registering || resetting) && credentials.password !== values.get('confirm-password')) {
      setError('The passwords must match.')
      return
    }
    setError('')
    setNotice('')
    setBusy(true)
    try {
      const redirectTo = `${window.location.origin}${window.location.pathname}`
      if (requestingReset) {
        const result = await auth.db.auth.resetPasswordForEmail(credentials.email, { redirectTo })
        if (result.error) {
          setError(passwordResetErrors.get(result.error.code ?? '') ?? 'Could not send the reset link. Try again.')
        } else {
          setNotice('If a Canta account exists for this email, check your inbox for a password reset link.')
        }
      } else if (resetting) {
        const { data: { user }, error: sessionError } = await auth.db.auth.getUser()
        if (sessionError || user?.id !== recoveryUserId) {
          setRecoveryUserId(null)
          return
        }
        const result = await auth.db.auth.updateUser({ password: credentials.password })
        if (result.error) {
          setError(passwordResetErrors.get(result.error.code ?? '') ?? 'Could not update your password. Try again or request a new link.')
        } else {
          switchForm('sign-in', 'Your password was updated.')
        }
      } else if (registering && requestedGroup) {
        const result = await auth.db.auth.signUp({
          ...credentials,
          options: {
            emailRedirectTo: redirectTo,
            data: { display_name: displayName, requested_group: requestedGroup.id },
          },
        })
        if (result.error) {
          setError(registrationErrors.get(result.error.code ?? '') ?? 'Could not create your account. Check the form and try again.')
        } else {
          switchForm('sign-in', result.data.session ? '' : 'Check your inbox for a confirmation link. Once your email is confirmed, sign in below.')
        }
      } else {
        const result = await auth.db.auth.signInWithPassword(credentials)
        if (result.error) {
          setError(result.error.code === 'user_banned' ? 'Your account is archived. Contact a Canta admin to restore access.' : result.error.code === 'email_not_confirmed'
            ? 'Confirm your email before signing in. Check your inbox for the confirmation link.'
            : 'Could not sign in. Check your email and password and try again.')
        }
      }
    } catch {
      setError('Could not reach Canta. Check your connection and try again.')
    } finally { setBusy(false) }
  }

  async function signOut() {
    if (auth.status !== 'ready' || busy) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const result = await auth.db.auth.signOut({ scope: 'local' })
      if (result.error) throw result.error
      switchForm('sign-in')
    } catch { setError('Could not sign out. Try again.') }
    finally { setBusy(false) }
  }

  if (auth.status === 'ready' && workspaceUserId && profile.result.status === 'ready' && profile.result.data) {
    return <>{error && <p className="app-notice" role="alert">{error}</p>}{notice && <p className="auth-confirmation" role="status">{notice}</p>}
      <Workspace key={workspaceUserId} userId={workspaceUserId} profile={profile.result.data} repository={createStudyApi(auth.db)} onProfileChange={profile.retry} onExit={() => void signOut()} /></>
  }

  return (
    <main className="login-layout">
      <div className="login-art">
        <Brand />
        <div className="login-art-content"><h1>Sheet music &amp;<br />rehearsal audio</h1><PianoKeyboard /></div>
      </div>
      <section className="login-panel" aria-labelledby="auth-title">
        <div>
          <h2 id="auth-title" ref={authHeading} tabIndex={-1}>{labels.heading}</h2>
          {notice && <p className="auth-confirmation" role="status">{notice}</p>}
          {!isSupabaseConfigured ? <p>Configure the Supabase project to enable choir accounts.</p> :
            auth.status === 'error' ? <><p>Could not start sign-in.</p><Button variant="outline" onClick={() => { setAuth({ status: 'loading' }); setAttempt((value) => value + 1) }}>Try again</Button></> :
            auth.status === 'loading' || (workspaceUserId && profile.result.status === 'loading') ? <p role="status">{resetting ? 'Checking your reset link…' : 'Getting your workspace ready…'}</p> :
            workspaceUserId ? <>
              <p>{profile.result.status === 'error' ? 'Your Canta profile could not load.' : 'Ask a Canta admin to check your account access, then try again.'}</p>
              <div className="login-actions">
                <Button disabled={busy} onClick={profile.retry}>{profile.result.status === 'error' ? 'Retry profile' : 'Check access'}</Button>
                <Button variant="outline" disabled={busy} onClick={() => void signOut()}>Sign out</Button>
              </div>
            </> : resetting && !hasRecoverySession ? <>
              <p>This reset link is unavailable. Request a new link to set your password.</p>
              <Button onClick={() => switchForm('forgot-password')}>Request a new link</Button>
            </> : <>
              <form key={form} className="login-form" onSubmit={submitAuth} aria-busy={busy}>
                {registering && <>
                  <p>A Canta admin assigns choir group access after registration.</p>
                  <label>Full name<input name="display-name" autoComplete="name" maxLength={100} required disabled={busy} /></label>
                  <label>Choir group<select name="requested-group" defaultValue="" required disabled={busy}>
                    <option value="" disabled>Choose your choir group</option>
                    {groups.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
                  </select></label>
                </>}
                {!resetting && <label>Email<input type="email" name="email" autoComplete="username" required disabled={busy} value={email} onChange={(event) => setEmail(event.target.value)} /></label>}
                {resetting && email && <p>{email}</p>}
                {!requestingReset && <label>{resetting ? 'New password' : 'Password'}<input type="password" name="password" autoComplete={registering || resetting ? 'new-password' : 'current-password'} required disabled={busy} /></label>}
                {(registering || resetting) && <label>Confirm password<input type="password" name="confirm-password" autoComplete="new-password" required disabled={busy} /></label>}
                <Button type="submit" disabled={busy}>{busy ? labels.pending : labels.submit}</Button>
              </form>
              <div className="auth-switch">
                {form === 'sign-in' ? <>
                  <span>New to Canta?</span>
                  <Button type="button" variant="link" disabled={busy} onClick={() => switchForm('register')}>Register</Button>
                  <Button type="button" variant="link" disabled={busy} onClick={() => switchForm('forgot-password')}>Forgot password?</Button>
                </> : <Button type="button" variant="link" disabled={busy} onClick={() => resetting ? void signOut() : switchForm('sign-in')}>{resetting ? 'Cancel and sign out' : 'Back to sign in'}</Button>}
              </div>
            </>}
          {error && <p className="form-error" role="alert">{error}</p>}
          {form === 'sign-in' && import.meta.env.DEV && onDemo && <div className="demo-entry"><Button variant="outline" disabled={busy} onClick={onDemo}>Open local demo</Button><small>Sample data, stored in this browser.</small></div>}
        </div>
      </section>
    </main>
  )
}

export default function App() {
  const [demo, setDemo] = useState(() => Boolean(Demo && (!isSupabaseConfigured || new URLSearchParams(location.search).has('demo'))))
  if (demo && Demo) return <Suspense fallback={<p className="route-loading" role="status">Loading the local demo…</p>}><Demo onExit={() => setDemo(false)} /></Suspense>
  return <LiveWorkspace onDemo={Demo ? () => setDemo(true) : undefined} />
}
