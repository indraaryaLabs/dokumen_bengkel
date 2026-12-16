import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, ChevronDown, ChevronRight, Download, FileText, LockKeyhole, LogOut, Plus, Search, X } from 'lucide-react'
import { documentKinds, balances, createFrom, duplicate, formatDate, newDocument, normalizedPhone, paperTitle, rupiah, statusFor, type Action, type Doc, type Kind, type State } from './model'
import { archivedValue, filterArchive, filters, invoiceQueue, isOverdue, nextDocument, paymentDocument, type Filter } from './ledger'
import { Brand, Dialog, DocChooser, ErrorText, KindIcon, Status } from './ui'
import { Editor } from './Editor'
import { DocumentView } from './DocumentView'
import { Settings } from './Settings'
import type { Theme } from './App'
import { changeView } from './motion'

export type Commit = (action: Action) => Promise<State>
type Section = 'list' | 'payments' | 'settings'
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

export function Workspace({ state, commit, theme, onTheme, onLock, onLogout, refresh }: {
  state: State; commit: Commit; theme: Theme; onTheme: (theme: Theme) => void; onLock: () => Promise<void>; onLogout: () => Promise<void>; refresh: () => Promise<void>
}) {
  const [screen, setScreen] = useState<Screen>(() => route(state))
  const [chooser, setChooser] = useState(false)
  const [accessMenu, setAccessMenu] = useState<'menu' | 'lock' | 'logout' | null>(null)
  const [sessionBusy, setSessionBusy] = useState(false)
  const [lockError, setLockError] = useState('')
  const [profileReturn, setProfileReturn] = useState<Doc | null>(null)
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<Filter>('Semua')
  const [kindFilter, setKindFilter] = useState<Kind | ''>('')
  const [toast, setToast] = useState('')
  const [returnSection, setReturnSection] = useState<'list' | 'payments'>('list')
  const exitEditor = useRef<(() => Promise<Doc>) | null>(null)
  const registerExit = useCallback((save: (() => Promise<Doc>) | null) => { exitEditor.current = save }, [])
  const detail = screen.type === 'detail' ? state.docs.find(doc => doc.id === screen.id) : null

  useEffect(() => {
    const change = () => changeView(() => setScreen(route(state)))
    window.addEventListener('hashchange', change)
    return () => window.removeEventListener('hashchange', change)
  }, [state])
  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(''), 3200)
    return () => window.clearTimeout(timer)
  }, [toast])

  function navigate(next: Screen) {
    const hash = next.type === 'settings' ? '#pengaturan' : next.type === 'payments' ? '#pembayaran' :
      next.type === 'detail' ? '#dokumen/' + next.id : next.type === 'editor' && next.doc.version ? '#dokumen/' + next.doc.id : ''
    changeView(() => {
      if (location.hash !== hash) history.pushState(null, '', location.pathname + location.search + hash)
      setScreen(next)
      window.scrollTo({ top: 0, behavior: 'instant' })
    })
  }
  async function section(type: Section) {
    try { if (screen.type === 'editor') await exitEditor.current?.() }
    catch { return }
    navigate({ type })
  }
  async function openAccessMenu() {
    try { if (screen.type === 'editor') await exitEditor.current?.() }
    catch { return }
    setLockError(''); setAccessMenu('menu')
  }
  async function sessionAction(kind: 'lock' | 'logout') {
    setSessionBusy(true); setLockError('')
    try { await (kind === 'lock' ? onLock() : onLogout()) }
    catch (error) { setLockError((error as Error).message) }
    finally { setSessionBusy(false) }
  }
  const list = () => navigate({ type: 'list' })
  const back = () => navigate({ type: returnSection })
  const backLabel = returnSection === 'payments' ? 'Pembayaran' : 'Dokumen'
  function edit(doc: Doc) { navigate({ type: 'editor', doc }) }
  function open(doc: Doc) {
    if (screen.type === 'list' || screen.type === 'payments') setReturnSection(screen.type)
    doc.issuedAt ? navigate({ type: 'detail', id: doc.id }) : edit(doc)
  }
  function issued(doc: Doc) { open(doc); setToast(documentKinds[doc.kind].label + ' telah terbit.') }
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
  const active = screen.type === 'payments' || screen.type === 'detail' && returnSection === 'payments' ? 'payments' :
    screen.type === 'settings' ? 'settings' : 'list'

  function reset() { setSearch(''); setFilter('Semua'); setKindFilter('') }
  function newDraft(kind: Kind) { setChooser(false); setReturnSection('list'); edit(newDocument(kind)) }
  function exportCsv() {
    const value = (input: string | number) => {
      const cell = String(input)
      const safe = /^\s*[=+\-@]/.test(cell) ? "'" + cell : cell
      return '"' + safe.replaceAll('"', '""') + '"'
    }
    const records = [
      ['Nomor', 'Jenis', 'Tanggal', 'Pelanggan', 'Pekerjaan', 'Status', 'Nilai IDR', 'Diterima IDR', 'Sisa IDR'],
      ...state.docs.filter(doc => doc.issuedAt).map(doc => {
        const { paid, remaining } = balances(doc, state, Boolean(doc.supersededBy))
        return [doc.number, paperTitle(doc), doc.date, doc.customer.name, doc.title, statusFor(doc, state), archivedValue(doc, state), paid, remaining]
      }),
    ]
    const url = URL.createObjectURL(new Blob(['\uFEFF', records.map(row => row.map(value).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }))
    const download = document.createElement('a')
    download.href = url
    download.download = 'Arsip-Dokumen-Bengkel.csv'
    download.click()
    setTimeout(() => URL.revokeObjectURL(url), 30_000)
  }

  return <div className={'app-frame ' + (screen.type === 'editor' ? 'editing' : '')}>
    <header className="masthead">
      <div className="masthead-inner">
        <button className="brand-link" onClick={() => void section('list')}><Brand name={state.profile.name || 'Dokumen Bengkel'} /></button>
        <nav aria-label="Ruang kerja" className="main-nav">
          {([{ type: 'list', title: 'Dokumen' }, { type: 'payments', title: 'Pembayaran' }, { type: 'settings', title: 'Pengaturan' }] as const).map(item =>
            <button key={item.type} aria-current={active === item.type ? 'page' : undefined} onClick={() => void section(item.type)}>{item.title}</button>)}
        </nav>
        <div className="header-actions">
          <button className="icon-btn lock-trigger" title="Akun dan sesi" aria-label="Akun dan sesi" aria-haspopup="dialog" onClick={() => void openAccessMenu()}><LockKeyhole size={18} /></button>
          {screen.type === 'list' && <button className="button primary header-create" onClick={() => setChooser(true)}><Plus size={18} /> <span>Dokumen baru</span></button>}
        </div>
      </div>
    </header>
    <div className="workspace" data-screen={screen.type}>
      {screen.type === 'list' && <main className="content list-page">
        <div className="page-heading archive-heading">
          <div><h1>Dokumen</h1><p className="muted">{state.docs.length ? state.docs.length + ' dokumen dalam arsip' : 'Estimasi, invoice, dan nota bengkel.'}</p></div>
          {!!queue.length && <button className="archive-total" onClick={() => void section('payments')}><span><small>Sisa invoice</small><strong className="num">{rupiah(outstanding)}</strong></span><ChevronRight size={18} /></button>}
        </div>
        {!state.profile.name && <div className="setup-banner"><div><strong>Lengkapi identitas bengkel</strong><p>Nama bengkel akan tercantum di setiap dokumen terbit.</p></div><button className="button secondary small" onClick={() => void section('settings')}>Isi profil <ArrowRight size={14} /></button></div>}
        <section className="listing" aria-label="Arsip dokumen">
          <div className="list-tools">
            <div className="filter-row" aria-label="Status dokumen">{filters.map(value => <button className="filter" aria-pressed={filter === value} key={value} onClick={() => setFilter(value)}>{value}</button>)}</div>
            <div className="list-controls">
              <label className="search-field"><Search size={17} /><input placeholder="Cari dokumen…" aria-label="Cari dokumen atau pelanggan" value={search} onChange={event => setSearch(event.target.value)} />
                {search && <button className="icon-btn search-clear" onClick={() => setSearch('')} aria-label="Hapus pencarian"><X size={15} /></button>}
              </label>
              <label className="select-label"><span className="sr-only">Jenis dokumen</span><select value={kindFilter} onChange={event => setKindFilter(event.target.value as Kind | '')}><option value="">Semua jenis</option>{(Object.keys(documentKinds) as Kind[]).map(kind => <option key={kind} value={kind}>{documentKinds[kind].label}</option>)}</select><ChevronDown size={15} /></label>
              {state.docs.some(doc => doc.issuedAt) && <button className="icon-btn export" title="Ekspor CSV" aria-label="Ekspor CSV" onClick={exportCsv}><Download size={17} /></button>}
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
        <div className="mobile-action"><button className="button primary" onClick={() => setChooser(true)}><Plus size={20} /> Dokumen baru</button></div>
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
      {screen.type === 'settings' && <Settings profile={state.profile} commit={commit} onBack={list} theme={theme} onTheme={onTheme} onBackup={() => exportBackup(state)} onSaved={() => {
        setToast('Pengaturan tersimpan.')
        if (profileReturn) { edit(profileReturn); setProfileReturn(null) }
      }} />}
      {screen.type === 'editor' && <Editor key={screen.doc.id} initial={screen.doc} state={state} customers={customers} savedLines={savedLines} commit={commit}
        registerExit={registerExit} backLabel={backLabel} onBack={back} onIssued={issued} onReload={refresh} onProfile={doc => { setProfileReturn(doc); navigate({ type: 'settings' }) }} />}
      {detail && <DocumentView key={detail.id} doc={detail} state={state} commit={commit} backLabel={backLabel} onBack={back} open={open}
        onDuplicate={() => edit(duplicate(detail))} onRevise={() => edit(createFrom(detail, detail.kind, true))}
        onCreate={kind => createRelated(detail, kind)} onInvoice={() => createRelated(detail, 'invoice')} onNotice={setToast} />}
    </div>
    {chooser && <DocChooser onClose={() => setChooser(false)} onChoose={newDraft} />}
    {accessMenu === 'menu' && <Dialog title="Akun dan sesi" onClose={() => setAccessMenu(null)}>
      <div className="choices">
        <button className="choice" onClick={() => setAccessMenu('lock')}><LockKeyhole size={18} /><span><strong>Kunci ruang kerja</strong><small>Buka lagi dengan PIN.</small></span></button>
        <button className="choice" onClick={() => setAccessMenu('logout')}><LogOut size={18} /><span><strong>Keluar</strong><small>Akhiri sesi di perangkat ini.</small></span></button>
      </div>
    </Dialog>}
    {(accessMenu === 'lock' || accessMenu === 'logout') && <Dialog title={accessMenu === 'lock' ? 'Kunci ruang kerja?' : 'Keluar dari Dokumen Bengkel?'} onClose={() => setAccessMenu(null)} dismissible={!sessionBusy}>
      <p className="muted">{accessMenu === 'lock' ? 'Buka kembali ruang kerja ini dengan PIN Anda.' : 'Masuk kembali dengan akun pemilik dan PIN untuk membuka dokumen.'}</p><ErrorText error={lockError} />
      <div className="dialog-actions"><button className="button secondary" disabled={sessionBusy} onClick={() => setAccessMenu(null)}>Batal</button><button className="button primary" disabled={sessionBusy} onClick={() => void sessionAction(accessMenu)}>{sessionBusy ? 'Memproses…' : accessMenu === 'lock' ? 'Kunci' : 'Keluar'}</button></div>
    </Dialog>}
    {toast && <div className="toast" role="status">{toast}</div>}
  </div>
}

function exportBackup(state: State) {
  const saved = { format: 'satuarah-dokumen-bengkel', version: 1, exportedAt: new Date().toISOString(), workspace: state }
  const url = URL.createObjectURL(new Blob([JSON.stringify(saved, null, 2)], { type: 'application/json' }))
  const download = document.createElement('a')
  download.href = url
  download.download = 'dokumen-bengkel-cadangan-' + saved.exportedAt.slice(0, 10) + '.json'
  download.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000)
}
