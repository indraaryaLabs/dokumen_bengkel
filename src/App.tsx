import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { ArrowRight, LockKeyhole } from 'lucide-react'
import { getSession, getState, request, RequestError, saveAction, type Session } from './api'
import type { Action, State } from './model'
import { BUSINESS_NAME } from './branding'
import { Brand, Dialog, ErrorText } from './ui'
import { Workspace } from './Workspace'

export type Theme = 'system' | 'light' | 'dark'
const presets = new Set(['system', 'light', 'dark'])
const sessionEvent = 'bengkel-session-changed'
const activityEvent = 'bengkel-session-activity'
const nativeSignIn = '/signin-with-chatgpt?return_to=/'

export function App() {
  const [theme, setTheme] = useState<Theme>(() => {
    const saved = localStorage.getItem('bengkel-theme')
    return saved && presets.has(saved) ? saved as Theme : 'system'
  })
  const [session, setSession] = useState<Session | null>(null)
  const [state, setState] = useState<State | null>(null)
  const [starting, setStarting] = useState(true)
  const [error, setError] = useState('')
  const [loginUrl, setLoginUrl] = useState('')
  const loadEpoch = useRef(0)
  const [recoveryCode, setRecoveryCode] = useState('')

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    localStorage.setItem('bengkel-theme', theme)
  }, [theme])

  const load = useCallback(async () => {
    const revision = ++loadEpoch.current
    setStarting(true)
    setError('')
    try {
      const next = await getSession()
      const records = next.unlocked ? await getState() : null
      if (revision !== loadEpoch.current) return
      setSession(next)
      setLoginUrl('')
      setState(records)
      return records
    } catch (caught) {
      if (revision !== loadEpoch.current) return
      if (caught instanceof RequestError && ['LOCKED', 'SIGN_IN'].includes(caught.code ?? '')) {
        setState(null)
        setSession(previous => caught.code === 'LOCKED' ? { ...previous, unlocked: false, setup: false, email: '' } : null)
        setLoginUrl(caught.code === 'SIGN_IN' ? caught.loginUrl ?? nativeSignIn : '')
      } else {
        setError((caught as Error).message)
      }
    } finally { if (revision === loadEpoch.current) setStarting(false) }
  }, [])
  const verifySession = useCallback(async (clearOnFailure = false) => {
    const epoch = loadEpoch.current
    try {
      const next = await getSession()
      if (epoch !== loadEpoch.current) return
      setSession(next)
      if (!next.unlocked) { setState(null); setRecoveryCode('') }
    } catch (caught) {
      if (epoch !== loadEpoch.current) return
      if (caught instanceof RequestError && caught.code === 'SIGN_IN') { void load(); return }
      if (clearOnFailure) {
        setSession(previous => previous && { ...previous, unlocked: false })
        setRecoveryCode('')
        setState(null)
      }
    }
  }, [load])

  const renewSession = useCallback(async () => {
    const epoch = loadEpoch.current
    try {
      const result = await request<{ validUntil: number }>('/api/activity', {})
      if (epoch === loadEpoch.current) {
        setSession(previous => previous?.unlocked ? { ...previous, validUntil: result.validUntil } : previous)
        localStorage.setItem(activityEvent, String(result.validUntil))
      }
      return result.validUntil
    } catch (caught) {
      if (epoch === loadEpoch.current && caught instanceof RequestError && ['LOCKED', 'SIGN_IN'].includes(caught.code ?? '')) void verifySession(true)
      throw caught
    }
  }, [verifySession])

  useEffect(() => {
    void load()
    const refreshSession = (event: StorageEvent) => {
      if (event.key === activityEvent) { void verifySession(); return }
      if (event.key !== sessionEvent) return
      setState(null)
      setRecoveryCode('')
      void load()
    }
    const refreshOnReturn = (event: PageTransitionEvent) => {
      if (!event.persisted) return
      setState(null)
      void load()
    }
    window.addEventListener('storage', refreshSession)
    window.addEventListener('pageshow', refreshOnReturn)
    return () => {
      window.removeEventListener('storage', refreshSession)
      window.removeEventListener('pageshow', refreshOnReturn)
    }
  }, [load, verifySession])

  const sharedSession = session?.shared === true && session.unlocked
  useEffect(() => {
    if (!sharedSession) return
    function refreshOnFocus() {
      if (document.visibilityState !== 'visible') return
      const epoch = loadEpoch.current
      void getState().then(records => {
        if (epoch === loadEpoch.current) setState(previous => !previous || previous.revision > records.revision ? previous : records)
      }).catch(caught => {
        if (epoch === loadEpoch.current && caught instanceof RequestError && ['LOCKED', 'SIGN_IN'].includes(caught.code ?? '')) void verifySession(true)
      })
    }
    document.addEventListener('visibilitychange', refreshOnFocus)
    return () => document.removeEventListener('visibilitychange', refreshOnFocus)
  }, [sharedSession, verifySession])

  const commit = useCallback(async (action: Action) => {
    const revision = loadEpoch.current
    try {
      const next = await saveAction(action)
      if (revision === loadEpoch.current) setState(previous => previous && previous.revision > next.revision ? previous : next)
      return next
    } catch (caught) {
      if (caught instanceof RequestError && ['LOCKED', 'SIGN_IN'].includes(caught.code ?? '')) void load()
      throw caught
    }
  }, [load])

  async function unlock(pin: string, confirm: string, recovery?: string) {
    const result = await request<{ recovery?: string }>('/api/session', { pin, confirm, recovery })
    if (result.recovery) setRecoveryCode(result.recovery)
    await load()
  }
  function clearSession() {
    ++loadEpoch.current
    setState(null)
    setRecoveryCode('')
    localStorage.setItem(sessionEvent, crypto.randomUUID())
  }

  async function lock() {
    await request('/api/lock', {})
    clearSession()
    await load()
  }

  async function logout() {
    const result = await request<{ redirect: string }>('/api/logout', {})
    clearSession()
    const path = result.redirect
    location.replace(path === '/' || path === '/signout-with-chatgpt?return_to=/' ? path : '/')
  }

  if (session?.unlocked && state) {
    return <><Workspace state={state} commit={commit} theme={theme} onTheme={setTheme} portfolio={session.portfolio} sharedAccount={session.shared} workspaceId={session.workspaceId} onLock={lock} onLogout={logout} refresh={load} sessionDeadline={session.validUntil} renewSession={renewSession} verifySession={verifySession} />
      {recoveryCode && <Dialog title="Simpan kode pemulihan" dismissible={false} onClose={() => undefined}>
        <p className="muted">Kode ini membantu Anda membuat PIN baru jika lupa. Simpan di tempat aman. Kode hanya muncul di layar ini.</p>
        <label>Kode pemulihan<input readOnly value={recoveryCode} onFocus={event => event.target.select()} /></label>
        <div className="dialog-actions"><button className="button secondary" onClick={async event => {
          const control = event.currentTarget
          try { await navigator.clipboard.writeText(recoveryCode); control.textContent = 'Tersalin' }
          catch { control.textContent = 'Salin dari kolom' }
        }}>Salin kode</button><button className="button primary" onClick={() => setRecoveryCode('')}>Sudah disimpan</button></div>
      </Dialog>}
    </>
  }
  return <LockScreen starting={starting} setup={session?.setup ?? false} awaitingOwner={session?.awaitingOwner ?? false}
    legacyPinAllowed={session?.legacyPin ?? !session?.portfolio} loginUrl={loginUrl} startError={error} unlock={unlock} reload={load} />
}

function LockScreen({ starting, setup, awaitingOwner, legacyPinAllowed, loginUrl, startError, unlock, reload }: {
  starting: boolean; setup: boolean; awaitingOwner: boolean; legacyPinAllowed: boolean; loginUrl: string; startError: string
  unlock: (pin: string, confirm: string, recovery?: string) => Promise<void>; reload: () => Promise<State | null | void>
}) {
  const [pin, setPin] = useState('')
  const [confirm, setConfirm] = useState('')
  const [recovering, setRecovering] = useState(false)
  const [legacyPin, setLegacyPin] = useState(false)
  const [recovery, setRecovery] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const screenRef = useRef<HTMLElement>(null)
  const confirmField = useRef<HTMLInputElement>(null)
  const pinType = typeof CSS !== 'undefined' && CSS.supports('-webkit-text-security', 'disc') ? 'text' : 'password'
  const needsConfirmation = setup || recovering
  const useLegacyPin = legacyPinAllowed && legacyPin && !needsConfirmation
  const pinLimit = useLegacyPin ? 10 : 6
  const pinPattern = useLegacyPin ? '[0-9]{6,10}' : '[0-9]{6}'
  const title = starting ? 'Membuka ruang kerja' : awaitingOwner ? 'Akun utama dalam penyiapan' :
    recovering ? 'Pulihkan PIN' : setup ? 'Buat PIN' : 'Masuk dengan PIN'

  function showRecovery(show: boolean) {
    setRecovering(show)
    setLegacyPin(false)
    setPin('')
    setConfirm('')
    setRecovery('')
    setError('')
  }

  useEffect(() => {
    const screen = screenRef.current
    const viewport = window.visualViewport
    if (!screen || !viewport) return

    let frame = 0
    const fitKeyboard = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const field = document.activeElement
        const editing = field instanceof HTMLInputElement && screen.contains(field)
        const inset = Math.round(window.innerHeight - viewport.height)
        // Pinch zoom also shrinks the visual viewport. Leave it to the browser.
        const keyboardOpen = viewport.scale === 1 && inset >= 80 && (editing || screen.hasAttribute('data-keyboard-open'))
        screen.toggleAttribute('data-keyboard-open', keyboardOpen)
        if (!keyboardOpen) {
          screen.style.removeProperty('--pin-keyboard-inset')
          return
        }
        screen.style.setProperty('--pin-keyboard-inset', `${inset}px`)
        if (!editing) return

        const inputBounds = field.getBoundingClientRect()
        const labelTop = field.closest('label')?.getBoundingClientRect().top ?? inputBounds.top
        const submitBottom = screen.querySelector('.lock-submit')?.getBoundingClientRect().bottom ?? inputBounds.bottom
        const margin = viewport.height < 200 ? 8 : 12
        const availableHeight = viewport.height - margin * 2
        const showSubmit = submitBottom - inputBounds.top <= availableHeight
        const showLabel = !showSubmit || submitBottom - labelTop <= availableHeight
        const top = showLabel ? labelTop : inputBounds.top
        const bottom = showSubmit ? submitBottom : inputBounds.bottom
        const above = top - viewport.offsetTop - margin
        const below = bottom - viewport.offsetTop - viewport.height + margin
        if (above < 0 || below > 0) window.scrollBy(0, above < 0 ? Math.floor(above) : Math.ceil(below))
      })
    }

    viewport.addEventListener('resize', fitKeyboard)
    window.addEventListener('resize', fitKeyboard)
    screen.addEventListener('focusin', fitKeyboard)
    return () => {
      cancelAnimationFrame(frame)
      viewport.removeEventListener('resize', fitKeyboard)
      window.removeEventListener('resize', fitKeyboard)
      screen.removeEventListener('focusin', fitKeyboard)
    }
  }, [])

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    if (pin.length < 6 || pin.length > pinLimit || (needsConfirmation && confirm.length !== 6)) {
      setError(useLegacyPin ? 'Masukkan PIN lama Anda.' : 'Masukkan PIN 6 digit.')
      return
    }
    setError('')
    setBusy(true)
    try { await unlock(pin, confirm, recovering ? recovery : undefined); setPin(''); setConfirm('') }
    catch (caught) { setError((caught as Error).message) }
    finally { setBusy(false) }
  }
  return <main ref={screenRef} className="lock-layout pin-screen">
    <div className="lock-top"><Brand /><span>Akses privat</span></div>
    <div className="lock-identity" aria-hidden="true">
      <div className="identity-body"><strong>Ruang kerja dokumen</strong><p>Estimasi, invoice, dan bukti pembayaran bengkel.</p></div>
      <div className="lock-paper">
        <div className="lock-paper-header"><span>{BUSINESS_NAME}</span><strong>Invoice</strong></div>
        <div className="lock-paper-contact"><i /><i /></div>
        <div className="lock-paper-lines"><i /><i /><i /><i /></div>
        <div className="lock-paper-total"><i /><i /></div>
      </div>
    </div>
    <div className="lock-card">
      <div className="lock-context"><LockKeyhole size={15} strokeWidth={1.7} /> Akses pemilik</div>
      <h1>{title}</h1>
      {starting ? <p className="muted">Memeriksa akses…</p> : loginUrl ?
        <><p className="muted">{location.search.includes('login=expired') ? 'Sesi login telah kedaluwarsa. Coba masuk kembali.' : 'Gunakan akun ChatGPT pemilik ruang kerja ini.'}</p><a className="button primary" href={loginUrl === '/api/auth-start' ? loginUrl : nativeSignIn} target="_top">Masuk dengan ChatGPT <ArrowRight size={16} /></a></> :
        startError ? <><ErrorText error={startError} /><button className="button primary" onClick={reload}>Coba lagi</button></> :
        awaitingOwner ? <div className="lock-form"><p className="muted">Buka browser laptop yang menyimpan dokumen Anda untuk menautkan arsip ke akun utama.</p><button type="button" className="button secondary" onClick={reload}>Periksa lagi</button></div> :
        <form className="lock-form" data-pin-login={!needsConfirmation || undefined} onSubmit={submit}>
          {recovering && <label>Kode pemulihan<input value={recovery} required maxLength={38} autoComplete="off" spellCheck={false} onChange={event => setRecovery(event.target.value)} /></label>}
          <label className="pin-input">{recovering ? 'PIN baru (6 digit)' : useLegacyPin ? 'PIN lama' : 'PIN akses (6 digit)'}<input className="pin-entry" type={pinType} inputMode="numeric" enterKeyHint={needsConfirmation ? 'next' : 'go'}
            autoComplete="off" pattern={pinPattern} minLength={6} maxLength={pinLimit} placeholder="••••••" required value={pin}
            onChange={event => setPin(event.target.value.replace(/[^0-9]/g, '').slice(0, pinLimit))}
            onKeyDown={event => { if (needsConfirmation && event.key === 'Enter') { event.preventDefault(); confirmField.current?.focus() } }} /></label>
          {needsConfirmation && <label className="pin-input">Ulangi PIN<input className="pin-entry" ref={confirmField} type={pinType} inputMode="numeric" enterKeyHint="done"
            autoComplete="off" pattern="[0-9]{6}" minLength={6} maxLength={6} placeholder="••••••" required value={confirm}
            onChange={event => setConfirm(event.target.value.replace(/[^0-9]/g, '').slice(0, 6))} /></label>}
          <ErrorText error={error} />
          <button className="button primary lock-submit" disabled={busy}>{busy ? 'Memeriksa…' : needsConfirmation ? 'Simpan PIN' : 'Masuk'}{needsConfirmation && <ArrowRight size={16} aria-hidden="true" />}</button>
          {!setup && <div className="pin-actions">
            <button type="button" className="text-button PIN-reset" disabled={busy} onClick={() => showRecovery(!recovering)}>{recovering ? 'Kembali ke PIN' : 'Lupa PIN?'}</button>
            {legacyPinAllowed && !recovering && <button type="button" className="text-button" disabled={busy}
              onClick={() => { setLegacyPin(value => !value); setPin(''); setError('') }}>{useLegacyPin ? 'PIN 6 digit' : 'PIN lama'}</button>}
          </div>}
        </form>}
    </div>
    <div className="lock-footer">SatuArah</div>
  </main>
}
