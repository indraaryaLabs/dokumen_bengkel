import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ChevronRight, Download, FileText, LockKeyhole, Plus, Search, Settings2, Wallet, X } from 'lucide-react'
import { documentKinds, createFrom, duplicate, formatDate, newDocument, normalizedPhone, paperTitle, rupiah, type Action, type Doc, type Kind, type State } from './model'
import { ChoiceField } from './Fields'
import { ArchiveExport } from './ArchiveExport'
import { archivedValue, filterArchive, filters, invoiceQueue, isOverdue, nextDocument, paymentDocument, type Filter } from './ledger'
import { BUSINESS_NAME } from './branding'
import { Brand, Dialog, DocChooser, ErrorText, KindIcon, Status } from './ui'
import { Editor } from './Editor'
import { DocumentView } from './DocumentView'
import { Settings } from './Settings'
import type { Theme } from './App'
import { changeView } from './motion'
import { sessionWarningMs } from '../shared/session-policy'

export type Commit = (action: Action) => Promise<State>
type Section = 'list' | 'payments' | 'settings'
const sections = [{ type: 'list', title: 'Dokumen', Icon: FileText }, { type: 'payments', title: 'Pembayaran', Icon: Wallet }, { type: 'settings', title: 'Pengaturan', Icon: Settings2 }] as const

type Screen = { type: 'list' } | { type: 'payments' } | { type: 'settings' } | { type: 'editor'; doc: Doc } | { type: 'detail'; id: string }

function route(state: State): Screen {
  const hash = location.hash.slice(1)
  if (hash === 'pengaturan') return { type: 'settings' }
  if (hash === 'pembayaran') return { type: 'payments' }
  const id = hash.startsWith('dokumen/') ? hash.split('/')[1] : ''
  const doc = id && state.docs.find(item => item.id === id)
  if (doc) return doc.issuedAt ? { type: 'detail', id: doc.id } : { type: 'editor', doc }
  return { type: 'list' }
}

export function Workspace({ state, commit, theme, onTheme, onLock, onLogout, refresh, demo = false, portfolio = false, sharedAccount, workspaceId, sessionDeadline, renewSession, verifySession }: {
  state: State; commit: Commit; theme: Theme; onTheme: (theme: Theme) => void; onLock: () => Promise<void>; onLogout: () => Promise<void>; refresh: () => Promise<State | null | void>; demo?: boolean; portfolio?: boolean
  sharedAccount?: boolean; workspaceId?: string; sessionDeadline?: number; renewSession?: () => Promise<number>; verifySession?: (clearOnFailure: boolean) => Promise<void>
}) {
  const [screen, setScreen] = useState<Screen>(() => route(state))
  const [chooser, setChooser] = useState(false)
  const [archiveExport, setArchiveExport] = useState(false)
  const [accessMenu, setAccessMenu] = useState<'lock' | 'logout' | null>(null)
  const [sessionBusy, setSessionBusy] = useState(false)
  const [lockError, setLockError] = useState('')
  const [expiryWarning, setExpiryWarning] = useState(false)
  const [expiryError, setExpiryError] = useState('')
  const [extending, setExtending] = useState(false)
  const activity = useRef(Date.now())
  const sentAt = useRef(0)
  const checkingSession = useRef(false)
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<Filter>('Semua')
  const [kindFilter, setKindFilter] = useState<Kind | ''>('')
  const [toast, setToast] = useState('')
  const navEpoch = useRef(0)
  const scrollPositions = useRef({ list: 0, payments: 0 })
  const [returnSection, setReturnSection] = useState<'list' | 'payments'>('list')
  const exitEditor = useRef<(() => Promise<Doc>) | null>(null)
  const registerExit = useCallback((save: (() => Promise<Doc>) | null) => { exitEditor.current = save }, [])
  const detail = screen.type === 'detail' ? state.docs.find(doc => doc.id === screen.id) : null

  useEffect(() => {
    if (!sessionDeadline || !renewSession || !verifySession) return
    const deadline = sessionDeadline
    const renew = renewSession
    const verify = verifySession
    const registerActivity = () => {
      if (document.visibilityState === 'visible') activity.current = Date.now()
    }
    const signal = () => {
      if (checkingSession.current) return
      const now = Date.now()
      if (now >= deadline) {
        checkingSession.current = true
        void verify(true).finally(() => { checkingSession.current = false })
        return
      }
      if (activity.current > sentAt.current && now - sentAt.current >= 60_000 && (now < deadline - sessionWarningMs || !sentAt.current)) {
        sentAt.current = now
        checkingSession.current = true
        void renew().catch(() => undefined).finally(() => { checkingSession.current = false })
      }
      setExpiryWarning(now >= deadline - sessionWarningMs)
    }
    const events = ['pointerdown', 'keydown', 'input', 'scroll'] as const
    for (const event of events) window.addEventListener(event, registerActivity, { capture: true, passive: true })
    document.addEventListener('visibilitychange', signal)
    const timer = window.setInterval(signal, 5_000)
    signal()
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', signal)
      for (const event of events) window.removeEventListener(event, registerActivity, true)
    }
  }, [sessionDeadline, renewSession, verifySession])

  useEffect(() => {
    if (!expiryWarning) return
    setExpiryError('')
    let active = true
    void exitEditor.current?.().catch(() => { if (active) setExpiryError('Draf belum tersimpan. Lanjutkan sesi untuk mencoba lagi.') })
    return () => { active = false }
  }, [expiryWarning])

  async function extendSession() {
    setExtending(true); setExpiryError('')
    try {
      const validUntil = await renewSession?.()
      sentAt.current = Date.now()
      if (validUntil && validUntil > Date.now() + sessionWarningMs) setExpiryWarning(false)
      else setExpiryError('Batas sesi sudah dekat. Kunci ruang kerja, lalu masuk kembali dengan PIN.')
    } catch (error) { setExpiryError((error as Error).message) }
    finally { setExtending(false) }
  }

  useEffect(() => {
    const restoration = history.scrollRestoration
    history.scrollRestoration = 'manual'
    return () => { history.scrollRestoration = restoration }
  }, [])
  useEffect(() => {
    const change = async () => {
      const navigation = ++navEpoch.current
      const next = route(state)
      if (screen.type === 'editor') {
        try { await exitEditor.current?.() }
        catch {
          if (navigation === navEpoch.current) history.replaceState(history.state, '', '#dokumen/' + screen.doc.id)
          return
        }
      }
      if (navigation !== navEpoch.current) return
      const top = next.type === 'list' || next.type === 'payments' ? scrollPositions.current[next.type] : 0
      changeView(() => setScreen(next), { direction: 'backward', after: () => window.scrollTo({ top, behavior: 'instant' }) })
    }
    window.addEventListener('hashchange', change)
    return () => window.removeEventListener('hashchange', change)
  }, [screen, state])
  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(''), 3200)
    return () => window.clearTimeout(timer)
  }, [toast])

  function navigate(next: Screen, replace = false) {
    navEpoch.current += 1
    if (screen.type === 'list' || screen.type === 'payments') scrollPositions.current[screen.type] = window.scrollY
    const hash = next.type === 'settings' ? '#pengaturan' : next.type === 'payments' ? '#pembayaran' :
      next.type === 'detail' ? '#dokumen/' + next.id : next.type === 'editor' ? '#dokumen/' + next.doc.id : ''
    const toDocument = next.type === 'editor' || next.type === 'detail'
    const fromDocument = screen.type === 'editor' || screen.type === 'detail'
    const top = next.type === 'list' || next.type === 'payments' ? scrollPositions.current[next.type] : 0
    changeView(() => {
      if (location.hash !== hash) {
        const url = location.pathname + location.search + hash
        if (replace) history.replaceState(history.state, '', url)
        else history.pushState({ workspaceBack: screen.type === 'list' || screen.type === 'payments' ? screen.type : null }, '', url)
      }
      setScreen(next)
    }, {
      direction: toDocument ? 'forward' : fromDocument ? 'backward' : 'section',
      after: () => window.scrollTo({ top, behavior: 'instant' }),
    })
  }
  async function section(type: Section) {
    if (screen.type === type) return
    try { if (screen.type === 'editor') await exitEditor.current?.() }
    catch { return }
    navigate({ type })
  }
  function openAccessMenu() {
    setLockError(''); setAccessMenu('lock')
  }
  async function sessionAction(kind: 'lock' | 'logout') {
    setSessionBusy(true); setLockError('')
    try {
      await exitEditor.current?.()
      await (kind === 'lock' ? onLock() : onLogout())
    }
    catch (error) { setLockError((error as Error).message) }
    finally { setSessionBusy(false) }
  }
  const list = () => navigate({ type: 'list' })
  const back = () => {
    if (history.state?.workspaceBack === returnSection) history.back()
    else navigate({ type: returnSection }, true)
  }
  const backLabel = returnSection === 'payments' ? 'Pembayaran' : 'Dokumen'
  function edit(doc: Doc) { navigate({ type: 'editor', doc }) }
  function open(doc: Doc) {
    if (screen.type === 'list' || screen.type === 'payments') setReturnSection(screen.type)
    doc.issuedAt ? navigate({ type: 'detail', id: doc.id }) : edit(doc)
  }
  function issued(doc: Doc) {
    navigate({ type: 'detail', id: doc.id }, true)
    setToast(doc.kind === 'invoice' && doc.snapshot?.remaining === 0 ? 'Invoice terbit dan tercatat lunas.' : documentKinds[doc.kind].label + ' telah terbit.')
  }
  function createRelated(doc: Doc, kind: 'invoice' | 'balance' | 'receipt') {
    const existing = nextDocument(state, doc, kind)
    existing ? open(existing) : edit(createFrom(doc, kind))
  }

  const customers = useMemo(() => {
    const data = new Map<string, Doc['customer']>()
    for (const doc of state.docs) {
      if (!doc.customer.name) continue
      const key = doc.customer.name.toLowerCase() + '/' + normalizedPhone(doc.customer.phone)
      if (!data.has(key)) data.set(key, doc.customer)
    }
    return [...data.values()].slice(0, 80)
  }, [state.docs])
  const savedLines = useMemo(() => {
    const data = new Map<string, Doc['lines'][number]>()
    for (const doc of state.docs) for (const line of doc.lines) {
      const key = line.label.toLowerCase()
      if (key && !data.has(key)) data.set(key, line)
    }
    return [...data.values()].slice(0, 80)
  }, [state.docs])
  const queue = useMemo(() => invoiceQueue(state), [state])
  const shown = useMemo(() => filterArchive(state, search, filter, kindFilter), [state, search, filter, kindFilter])
  const outstanding = queue.reduce((sum, invoice) => sum + invoice.remaining, 0)
  const overdue = queue.filter(invoice => isOverdue(invoice.doc))
  const showMobileNav = screen.type === 'list' || screen.type === 'payments' || screen.type === 'settings'
  const active = screen.type === 'payments' || screen.type === 'detail' && returnSection === 'payments' ? 'payments' :
    screen.type === 'settings' ? 'settings' : 'list'

  function reset() { setSearch(''); setFilter('Semua'); setKindFilter('') }
  function newDraft(kind: Kind) {
    setChooser(false)
    setReturnSection(screen.type === 'payments' ? 'payments' : 'list')
    edit(newDocument(kind))
  }
  return <div className={'app-frame ' + (screen.type === 'editor' ? 'editing' : screen.type === 'detail' ? 'viewing-document' : '')}>
    <header className="masthead">
      <div className="masthead-inner">
        <button className="brand-link" onClick={() => void section('list')}><Brand /></button>
        <nav aria-label="Ruang kerja" className="main-nav" data-active={active}>
          {sections.map(item =>
            <button key={item.type} aria-current={active === item.type ? 'page' : undefined} onClick={() => void section(item.type)}>{item.title}</button>)}
        </nav>
        <div className="header-actions">
          <button className="icon-btn lock-trigger" title={demo ? "Tutup ruang uji" : "Kunci ruang kerja"} aria-label={demo ? "Tutup ruang uji" : "Kunci ruang kerja"} aria-haspopup="dialog" onClick={openAccessMenu}><LockKeyhole size={18} /></button>
          {screen.type === 'list' && <button className="button primary header-create" onClick={() => setChooser(true)}><Plus size={18} /> <span>Dokumen baru</span></button>}
        </div>
      </div>
    </header>
    {portfolio && !sharedAccount && <div className="portfolio-strip">Arsip perangkat</div>}
    <div className="workspace" data-screen={screen.type}>
      {screen.type === 'list' && <main className="content list-page">
        <div className="page-heading archive-heading">
          <div><h1>Arsip dokumen</h1><p className="muted">{state.docs.length ? (filter === 'Diarsipkan' ? state.docs.filter(doc => doc.archivedAt).length + ' diarsipkan' : state.docs.filter(doc => !doc.archivedAt).length + ' di daftar') : 'Estimasi, invoice, dan nota bengkel'}</p></div>
          {!!queue.length && <button className="archive-total" onClick={() => void section('payments')}><span><small>Sisa invoice</small><strong className="num">{rupiah(outstanding)}</strong></span><ChevronRight size={18} /></button>}
        </div>
        <section className="listing" aria-label="Arsip dokumen">
          <div className="list-tools">
            <div className="filter-row" aria-label="Status dokumen">{filters.map(value => <button className="filter" aria-pressed={filter === value} key={value} onClick={() => setFilter(value)}>{value}</button>)}</div>
            <div className="list-controls">
              <label className="search-field"><Search size={17} /><input placeholder="Cari dokumen…" aria-label="Cari dokumen atau pelanggan" value={search} onChange={event => setSearch(event.target.value)} />
                {search && <button className="icon-btn search-clear" onClick={() => setSearch('')} aria-label="Hapus pencarian"><X size={15} /></button>}
              </label>
              <ChoiceField compact label="Jenis dokumen" className="archive-kind" value={kindFilter} onChange={setKindFilter}
                options={[{ value: '', label: 'Semua jenis' }, ...(Object.keys(documentKinds) as Kind[]).map(value => ({ value, label: documentKinds[value].label }))]} />
              {state.docs.some(doc => doc.issuedAt) && <button className="button secondary archive-export" aria-haspopup="dialog" onClick={() => setArchiveExport(true)}><Download size={16} /> Ekspor arsip</button>}
            </div>
          </div>
          {shown.length ? <div className="doc-list">
            <div className="list-labels" aria-hidden="true"><span>Dokumen</span><span>Pelanggan</span><span>Status</span><span>Tanggal</span><span>Nilai</span><span /></div>
            {shown.map(doc => <button className="doc-row" key={doc.id} onClick={() => open(doc)}>
              <span className="doc-name"><KindIcon kind={doc.kind} size={19} /><span><strong>{doc.title || 'Draf tanpa judul'}</strong><small>{paperTitle(doc)}{doc.number && <span className="ref"> · {doc.number}</span>}</small></span></span>
              <span className="doc-client">{doc.customer.name || '—'}</span>
              <span className="doc-status"><Status doc={doc} state={state} /></span>
              <span className="doc-date">{formatDate(doc.date)}</span>
              <span className="doc-value num">{rupiah(archivedValue(doc, state))}</span>
              <ChevronRight className="row-chevron" size={16} />
            </button>)}
          </div> : <div className="empty">
            {state.docs.length ? <Search size={25} strokeWidth={1.4} /> : <FileText size={30} strokeWidth={1.25} />}
            <h2>{state.docs.length ? 'Tidak ada hasil' : 'Belum ada dokumen'}</h2>
            <p>{state.docs.length ? 'Coba kata pencarian atau filter lain.' : 'Buat estimasi, invoice, atau nota pertama.'}</p>
            {state.docs.length > 0 && <button className="button secondary small" onClick={reset}>Reset filter</button>}
          </div>}
        </section>
      </main>}
      {screen.type === 'payments' && <main className="content payments-page">
        <div className="page-heading"><div><h1>Pembayaran</h1><p className="muted">Saldo invoice dan penerimaan bengkel.</p></div></div>
        <div className="payment-totals">
          <div><small>Sisa semua invoice</small><strong className="num">{rupiah(outstanding)}</strong></div>
          <div><small>Lewat jatuh tempo</small><strong className="num">{rupiah(overdue.reduce((sum, item) => sum + item.remaining, 0))}</strong></div>
        </div>
        <div className="payment-board">
          <section className="ledger-section">
            <div className="ledger-head"><h2>Perlu ditagih</h2><span className="muted">{queue.length} invoice</span></div>
            {queue.length ? queue.map(({ doc, remaining }) => <button className="payment-row" key={doc.id} onClick={() => open(doc)}>
              <span><strong>{doc.title}</strong><small>{doc.customer.name} · {doc.number}</small></span>
              <span><strong className="num">{rupiah(remaining)}</strong><small className={isOverdue(doc) ? 'overdue' : ''}>{doc.due ? 'Tempo ' + formatDate(doc.due) : 'Tanpa jatuh tempo'}</small></span><ChevronRight size={16} />
            </button>) : <p className="ledger-empty muted">Semua invoice sudah lunas atau belum ada yang diterbitkan.</p>}
          </section>
          <section className="ledger-section">
            <div className="ledger-head"><h2>Pembayaran terbaru</h2></div>
            {state.entries.length ? state.entries.slice().reverse().slice(0, 12).map(entry => {
              const doc = paymentDocument(state, entry)
              const correction = entry.amount < 0
              return <button className="payment-row" key={entry.id} disabled={!doc} onClick={() => doc && open(doc)}>
                <span><strong>{doc?.title || 'Penerimaan'}</strong><small>{correction ? 'Koreksi' : entry.method} · {formatDate(entry.date)}</small></span>
                <span><strong className="num">{rupiah(entry.amount)}</strong><small>{doc?.number}</small></span><ChevronRight size={16} />
              </button>
            }) : <p className="ledger-empty muted">Pembayaran yang dicatat akan muncul di sini.</p>}
          </section>
        </div>
      </main>}
      {screen.type === 'settings' && <Settings sharedAccount={sharedAccount} workspaceId={workspaceId} onLogout={portfolio || demo ? undefined : () => { setLockError(''); setAccessMenu('logout') }} profile={state.profile} commit={commit} onBack={list} theme={theme} onTheme={onTheme} onBackup={() => exportBackup(state)} onSaved={() => setToast('Pengaturan tersimpan.')} />}
      {screen.type === 'editor' && <Editor key={screen.doc.id} initial={screen.doc} state={state} customers={customers} savedLines={savedLines} commit={commit}
        registerExit={registerExit} backLabel={backLabel} onBack={back} onDeleted={() => { navigate({ type: 'list' }, true); setToast('Draf dihapus.') }} onIssued={issued} onReload={refresh} />}
      {detail && <DocumentView key={detail.id} doc={detail} state={state} commit={commit} backLabel={backLabel} onBack={back} open={open}
        onDuplicate={() => edit(duplicate(detail))} onRevise={() => edit(createFrom(detail, detail.kind, true))}
        onDeleted={() => { navigate({ type: 'list' }, true); setToast('Dokumen dihapus.') }} onCreate={kind => createRelated(detail, kind)} onInvoice={() => createRelated(detail, 'invoice')} onNotice={setToast} />}
    </div>
    {showMobileNav && <nav className="mobile-dock" aria-label="Navigasi bawah">
      <div className="dock-sections" data-active={active}>
        {sections.map(({ type, title, Icon }) => <button type="button" key={type} onClick={() => void section(type)} aria-current={active === type ? 'page' : undefined}>
          <span><Icon size={20} strokeWidth={1.75} aria-hidden="true" /></span>{title}
        </button>)}
      </div>
      <button type="button" className="dock-create" onClick={() => setChooser(true)} aria-label="Dokumen baru"><Plus size={23} strokeWidth={1.8} aria-hidden="true" /><span>Buat</span></button>
    </nav>}
    {chooser && <DocChooser onClose={() => setChooser(false)} onChoose={newDraft} />}
    {archiveExport && <ArchiveExport state={state} onClose={() => setArchiveExport(false)} />}
    {accessMenu && <Dialog title={accessMenu === 'logout' ? 'Keluar dari akun?' : demo ? 'Tutup ruang uji?' : 'Kunci ruang kerja?'} onClose={() => setAccessMenu(null)} dismissible={!sessionBusy}>
      <p className="muted">{accessMenu === 'logout' ? 'Masuk lagi dengan akun pemilik dan PIN untuk membuka dokumen.' : demo ? 'Ruang uji bisa dibuka lagi dari browser ini.' : 'Draf disimpan sebelum ruang kerja dikunci. Masukkan PIN untuk membuka kembali.'}</p><ErrorText error={lockError} />
      <div className="dialog-actions"><button className="button secondary" disabled={sessionBusy} onClick={() => setAccessMenu(null)}>Batal</button><button className="button primary" disabled={sessionBusy} onClick={() => void sessionAction(accessMenu)}>{sessionBusy ? 'Memproses…' : demo ? 'Tutup ruang uji' : accessMenu === 'lock' ? 'Kunci' : 'Keluar'}</button></div>
    </Dialog>}
    {expiryWarning && !accessMenu && <Dialog title="Sesi PIN akan berakhir" onClose={() => undefined} dismissible={false}>
      <p className="muted">Ruang kerja akan terkunci dalam waktu kurang dari dua menit. Pilih lanjutkan jika masih bekerja.</p>
      <ErrorText error={expiryError || lockError} />
      <div className="dialog-actions"><button className="button secondary" disabled={extending || sessionBusy} onClick={() => void sessionAction('lock')}>Kunci sekarang</button>
        <button className="button primary" disabled={extending || sessionBusy} onClick={() => void extendSession()}>{extending ? 'Memperpanjang…' : 'Lanjutkan sesi'}</button></div>
    </Dialog>}
    {toast && <div className="toast" role="status">{toast}</div>}
  </div>
}

function exportBackup(state: State) {
  const saved = { format: 'satuarah-dokumen-bengkel', version: 1, exportedAt: new Date().toISOString(), workspace: state }
  const url = URL.createObjectURL(new Blob([JSON.stringify(saved, null, 2)], { type: 'application/json' }))
  const download = document.createElement('a')
  download.href = url
  download.download = 'bengkel-las-bubut-ilham-cadangan-' + saved.exportedAt.slice(0, 10) + '.json'
  download.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000)
}
