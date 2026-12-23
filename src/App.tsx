import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { ArrowRight, Delete, LockKeyhole } from 'lucide-react'
import { getSession, getState, request, RequestError, saveAction, type Session } from './api'
import type { Action, State } from './model'
import { BUSINESS_NAME } from './branding'
import { Brand, Dialog, ErrorText } from './ui'
import { Workspace } from './Workspace'

export type Theme = 'system' | 'light' | 'dark'
const presets = new Set(['system', 'light', 'dark'])
const sessionEvent = 'bengkel-session-changed'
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
  useEffect(() => {
    void load()
    const refreshSession = (event: StorageEvent) => {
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
  }, [load])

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
    return <><Workspace state={state} commit={commit} theme={theme} onTheme={setTheme} portfolio={session.portfolio} onLock={lock} onLogout={logout} refresh={load} />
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
  return <LockScreen starting={starting} setup={session?.setup ?? false} portfolio={session?.portfolio ?? false} loginUrl={loginUrl} startError={error} unlock={unlock} reload={load} />
}

function LockScreen({ starting, setup, portfolio, loginUrl, startError, unlock, reload }: {
  starting: boolean; setup: boolean; portfolio: boolean; loginUrl: string; startError: string
  unlock: (pin: string, confirm: string, recovery?: string) => Promise<void>; reload: () => Promise<State | null | void>
}) {
  const [pin, setPin] = useState('')
  const [confirm, setConfirm] = useState('')
  const [recovering, setRecovering] = useState(false)
  const [recovery, setRecovery] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const confirmField = useRef<HTMLInputElement>(null)
  const pinType = typeof CSS !== 'undefined' && CSS.supports('-webkit-text-security', 'disc') ? 'text' : 'password'
  const needsConfirmation = setup || recovering
  const editingConfirmation = needsConfirmation && confirming
  function pressKey(digit?: number) {
    const update = editingConfirmation ? setConfirm : setPin
    update(value => digit === undefined ? value.slice(0, -1) : (value + digit).slice(0, 10))
  }
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    if (pin.length < 6 || (needsConfirmation && confirm.length < 6)) {
      setError('Masukkan PIN 6–10 digit.')
      return
    }
    setError('')
    setBusy(true)
    try { await unlock(pin, confirm, recovering ? recovery : undefined); setPin(''); setConfirm(''); setConfirming(false) }
    catch (caught) { setError((caught as Error).message) }
    finally { setBusy(false) }
  }
  return <main className="lock-layout pin-screen">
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
      <div className="lock-context"><LockKeyhole size={15} strokeWidth={1.7} /> {portfolio ? 'Ruang portofolio' : 'Akses pemilik'}</div>
      <h1>{starting ? 'Membuka ruang kerja' : recovering ? 'Pulihkan PIN' : setup ? 'Buat PIN Anda' : 'Masuk dengan PIN'}</h1>
      {starting ? <p className="muted">Memeriksa akses…</p> : loginUrl ?
        <><p className="muted">{location.search.includes('login=expired') ? 'Sesi login telah kedaluwarsa. Coba masuk kembali.' : 'Gunakan akun ChatGPT pemilik ruang kerja ini.'}</p><a className="button primary" href={loginUrl === '/api/auth-start' ? loginUrl : nativeSignIn} target="_top">Masuk dengan ChatGPT <ArrowRight size={16} /></a></> :
        startError ? <><ErrorText error={startError} /><button className="button primary" onClick={reload}>Coba lagi</button></> :
        <form className="lock-form" onSubmit={submit}>
          <p className="muted">{recovering ? 'Masukkan kode pemulihan untuk membuat PIN baru.' : setup ? portfolio ? 'Buat PIN 6–10 digit untuk ruang contoh di browser ini.' : 'Pilih 6–10 digit untuk mengunci ruang kerja ini.' : 'Masukkan PIN ruang kerja Anda.'}</p>
          {recovering && <label>Kode pemulihan<input value={recovery} required maxLength={38} autoComplete="off" spellCheck={false} onChange={event => setRecovery(event.target.value)} /></label>}
          <label>{recovering ? 'PIN baru' : 'PIN akses'}<input className="pin-entry" type={pinType} inputMode="numeric" enterKeyHint={needsConfirmation ? 'next' : 'go'}
            autoComplete="off" pattern="[0-9]*" minLength={6} maxLength={10} placeholder="••••••" required value={pin}
            data-keypad-target={(needsConfirmation && !editingConfirmation) || undefined} onFocus={() => setConfirming(false)}
            onChange={event => setPin(event.target.value.replace(/[^0-9]/g, '').slice(0, 10))}
            onKeyDown={event => { if (needsConfirmation && event.key === 'Enter') { event.preventDefault(); confirmField.current?.focus() } }} /></label>
          {needsConfirmation && <label>Ulangi PIN<input className="pin-entry" ref={confirmField} type={pinType} inputMode="numeric" enterKeyHint="done"
            autoComplete="off" pattern="[0-9]*" minLength={6} maxLength={10} required value={confirm}
            data-keypad-target={editingConfirmation || undefined} onFocus={() => setConfirming(true)}
            onChange={event => setConfirm(event.target.value.replace(/[^0-9]/g, '').slice(0, 10))} /></label>}
          <div className="pin-keypad" role="group" aria-label={editingConfirmation ? 'Papan angka untuk ulangi PIN' : 'Papan angka untuk PIN'}>
            {[1, 2, 3, 4, 5, 6, 7, 8, 9].map(digit => <button type="button" key={digit} disabled={busy} onClick={() => pressKey(digit)}>{digit}</button>)}
            {needsConfirmation && <button type="button" className="pin-keypad-field" disabled={busy} onClick={() => setConfirming(!editingConfirmation)}>{editingConfirmation ? 'PIN awal' : 'Berikutnya'}</button>}
            <button type="button" className="pin-keypad-zero" disabled={busy} onClick={() => pressKey(0)}>0</button>
            <button type="button" className="pin-keypad-delete" disabled={busy} aria-label="Hapus angka terakhir" onClick={() => pressKey()}><Delete size={19} aria-hidden="true" /></button>
          </div>
          <ErrorText error={error} />
          <button className="button primary lock-submit" disabled={busy}>{busy ? 'Memeriksa…' : setup || recovering ? 'Simpan PIN' : 'Buka ruang kerja'}<ArrowRight size={17} aria-hidden="true" /></button>
          {!setup && <button type="button" className="text-button PIN-reset" disabled={busy} onClick={() => { setRecovering(value => !value); setPin(''); setConfirm(''); setConfirming(false); setRecovery(''); setError('') }}>{recovering ? 'Kembali ke PIN' : 'Lupa PIN?'}</button>}
        </form>}
    </div>
    <div className="lock-footer">SatuArah</div>
  </main>
}
