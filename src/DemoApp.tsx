import { useCallback, useEffect, useState } from 'react'
import { ArrowRight } from 'lucide-react'
import type { Theme } from './App'
import { demoState } from './demo-store'
import type { Action, State } from './model'
import { Brand, ErrorText } from './ui'
import { Workspace } from './Workspace'

const sessionKey = 'bengkel-demo-open'

export function DemoApp() {
  const [state, setState] = useState<State | null>(null)
  const [theme, setTheme] = useState<Theme>('system')
  const [error, setError] = useState('')
  const [opening, setOpening] = useState(false)

  useEffect(() => { document.documentElement.dataset.theme = theme }, [theme])

  const open = useCallback(async () => {
    setOpening(true)
    setError('')
    try {
      const next = await demoState()
      sessionStorage.setItem(sessionKey, '1')
      setState(next)
    } catch (caught) { setError((caught as Error).message) }
    finally { setOpening(false) }
  }, [])
  useEffect(() => {
    if (sessionStorage.getItem(sessionKey)) void open()
  }, [open])

  async function commit(action: Action) {
    const next = await demoState(action)
    setState(previous => previous && previous.revision > next.revision ? previous : next)
    return next
  }
  async function close() {
    sessionStorage.removeItem(sessionKey)
    setState(null)
  }

  if (state) {
    return <>
      <div className="demo-notice">Mode uji · Gunakan data contoh. Perubahan tersimpan di browser ini.</div>
      <Workspace state={state} commit={commit} theme={theme} onTheme={setTheme} onLock={close} onLogout={close}
        refresh={async () => { const next = await demoState(); setState(next); return next }} demo />
    </>
  }

  return <main className="lock-layout demo-layout">
    <div className="lock-content">
      <div className="lock-card">
        <Brand />
        <h1>Mode uji</h1>
        <p className="muted">Coba membuat dokumen dan mengunduh PDF dengan data contoh. Dokumen uji tersimpan di browser ini.</p>
        <ErrorText error={error} />
        <button className="button primary" disabled={opening} onClick={open}>{opening ? 'Membuka…' : 'Buka ruang uji'}<ArrowRight size={17} /></button>
      </div>
    </div>
  </main>
}
