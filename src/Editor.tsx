import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowLeft, ChevronDown, CircleCheck, Ellipsis, Eye, Info, Plus, Trash2 } from 'lucide-react'
import { balances, documentKinds, lineTotal, MAX_MONEY, newLine, paymentMethods, rupiah, units, type Customer, type Doc, type Line, type Method, type State } from './model'
import { Dialog, ErrorText } from './ui'
import { DocumentPaper } from './DocumentPaper'
import type { Commit } from './Workspace'
import { changeView } from './motion'

export function MoneyInput({ value, onChange, label }: { value: number; onChange: (value: number) => void; label: string }) {
  return <label>{label}<span className="amount-field"><span>Rp</span><input inputMode="numeric" placeholder="0" value={value ? new Intl.NumberFormat('id-ID').format(value) : ''} onChange={event => {
    const next = Number(event.target.value.replace(/\D/g, ''))
    if (next <= MAX_MONEY) onChange(next)
  }} /></span></label>
}

export function Editor({ initial, state, customers, savedLines, commit, onBack, onIssued, onReload, onProfile, registerExit, backLabel }: {
  initial: Doc; state: State; customers: Customer[]; savedLines: Line[]; commit: Commit; onBack: () => void
  onIssued: (doc: Doc) => void; onReload: () => Promise<void>; onProfile: (doc: Doc) => void
  registerExit: (save: (() => Promise<Doc>) | null) => void; backLabel: string
}) {
  const [doc, setDoc] = useState(initial)
  const [mobilePreview, setMobilePreview] = useState(false)
  const [notice, setNotice] = useState(initial.version ? 'Draf tersimpan' : '')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [discard, setDiscard] = useState(false)
  const [draftMenu, setDraftMenu] = useState(false)
  const [picking, setPicking] = useState<'customer' | 'item' | null>(null)
  const current = useRef(initial)
  const version = useRef(initial.version)
  const changed = useRef(0)
  const saved = useRef(0)
  const pipeline = useRef<Promise<Doc> | null>(null)
  const autosave = useRef<number | undefined>(undefined)
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    registerExit(persist)
    const preventLoss = (event: BeforeUnloadEvent) => {
      if (changed.current > saved.current) event.preventDefault()
    }
    window.addEventListener('beforeunload', preventLoss)
    return () => {
      mounted.current = false
      registerExit(null)
      window.clearTimeout(autosave.current)
      window.removeEventListener('beforeunload', preventLoss)
    }
  }, [registerExit])

  function write(patch: Partial<Doc>) {
    const value = { ...current.current, ...patch }
    current.current = value
    setDoc(value)
    changed.current += 1
    setError('')
    setNotice('Perubahan belum disimpan')
    window.clearTimeout(autosave.current)
    autosave.current = window.setTimeout(() => { void persist().catch(() => undefined) }, 720)
  }

  async function persist(): Promise<Doc> {
    window.clearTimeout(autosave.current)
    if (pipeline.current) await pipeline.current
    if (changed.current === saved.current) return { ...current.current, version: version.current }
    const mark = changed.current
    const source = current.current
    if (mounted.current) setNotice('Menyimpan draf…')
    const job = commit({ type: 'save', doc: source, expected: version.current }).then(result => {
      const stored = result.docs.find(item => item.id === source.id)
      if (!stored) throw new Error('Draf tidak ditemukan setelah penyimpanan.')
      saved.current = mark
      version.current = stored.version
      if (mounted.current) {
        setNotice(mark === changed.current ? 'Draf tersimpan' : 'Perubahan belum disimpan')
        const url = '#dokumen/' + stored.id
        if (location.hash !== url) history.replaceState(null, '', location.pathname + location.search + url)
      }
      return stored
    }).catch(caught => {
      if (mounted.current) { setError((caught as Error).message); setNotice('Draf belum tersimpan') }
      throw caught
    }).finally(() => { pipeline.current = null })
    pipeline.current = job
    await job
    return { ...current.current, version: version.current }
  }

  async function leave() {
    try { await persist(); onBack() } catch { /* Error is visible in the editor. */ }
  }
  async function profile() {
    try { onProfile(await persist()) } catch { /* Keep the unsaved editor open. */ }
  }
  async function issue() {
    window.clearTimeout(autosave.current)
    setBusy(true); setError('')
    try {
      if (pipeline.current) await pipeline.current
      const result = await commit({ type: 'issue', doc: current.current, expected: version.current })
      const issued = result.docs.find(item => item.id === current.current.id)
      if (!issued?.issuedAt) throw new Error('Dokumen belum berhasil diterbitkan.')
      onIssued(issued)
    } catch (caught) {
      setError((caught as Error).message)
      setConfirm(false)
    } finally { setBusy(false) }
  }
  async function removeDraft() {
    setBusy(true); setError('')
    window.clearTimeout(autosave.current)
    try {
      if (pipeline.current) await pipeline.current
      if (version.current) await commit({ type: 'discard', id: current.current.id, expected: version.current })
      onBack()
    } catch (caught) {
      setError((caught as Error).message); setDiscard(false)
    } finally { setBusy(false) }
  }
  function patchLine(id: string, change: Partial<Line>) {
    write({ lines: current.current.lines.map(line => line.id === id ? { ...line, ...change } : line) })
  }
  function customerField(key: keyof Customer, value: string) {
    write({ customer: { ...current.current.customer, [key]: value } })
  }

  const amounts = balances(doc, state)
  const source = state.docs.find(item => item.id === doc.source)
  const isSettlement = doc.kind === 'balance' || doc.kind === 'receipt'
  const header = doc.quote && doc.kind === 'estimate' ? 'Penawaran Harga' : documentKinds[doc.kind].label
  const knownInvoices = state.docs.filter(item => item.kind === 'invoice' && item.issuedAt && !item.supersededBy)
  return <main className="content editor-page">
    <div className="editor-heading">
      <button className="back" onClick={leave}><ArrowLeft size={17} /> {backLabel}</button>
      <div className="editor-caption">
        <div><p className="context-label">{doc.revises ? 'Revisi' : 'Penyusunan dokumen'}</p><h1>{header}</h1></div>
        <div className="editor-status"><span className="muted saved-note" role="status">{notice === 'Draf tersimpan' && <CircleCheck size={16} />}{notice || 'Draf baru'}</span><button type="button" className="icon-btn outline" aria-label="Opsi draf" onClick={() => setDraftMenu(true)}><Ellipsis size={19} /></button></div>
      </div>
      <div className="editor-switch" aria-label="Mode editor">
        <button type="button" aria-pressed={!mobilePreview} onClick={() => { if (mobilePreview) changeView(() => setMobilePreview(false), '.editor-grid') }}>Isi dokumen</button>
        <button type="button" aria-pressed={mobilePreview} onClick={() => { if (!mobilePreview) changeView(() => setMobilePreview(true), '.editor-grid') }}><Eye size={16} /> Pratinjau</button>
      </div>
    </div>
    <div className={'editor-grid ' + (mobilePreview ? 'preview-active' : '')}>
      <form className="editor-form" onSubmit={event => { event.preventDefault(); setError(''); setConfirm(true) }}>
        {isSettlement && !doc.revises && <section className="form-section">
          <h2>Referensi transaksi</h2>
          <label>Invoice sumber<select value={doc.source} onChange={event => {
            const invoice = knownInvoices.find(item => item.id === event.target.value)
            write(invoice ? { source: invoice.id, ledger: invoice.ledger, customer: invoice.customer, title: invoice.title } : { source: '', ledger: doc.id })
          }}><option value="">Masukkan transaksi secara manual</option>{knownInvoices.map(item => <option key={item.id} value={item.id}>{item.number} · {item.title}</option>)}</select></label>
          {!source && <div className="field-grid manual-amounts">
            <label className="full">Nomor atau referensi transaksi<input required maxLength={100} value={doc.reference} onChange={event => write({ reference: event.target.value })} /></label>
            <MoneyInput label="Total transaksi" value={doc.externalTotal} onChange={value => write({ externalTotal: value })} />
            <MoneyInput label="Sudah diterima" value={doc.externalPaid} onChange={value => write({ externalPaid: value })} />
            {doc.kind === 'receipt' && <label>Metode pembayaran<select value={doc.method} onChange={event => write({ method: event.target.value as Method })}>{paymentMethods.map(method => <option key={method}>{method}</option>)}</select></label>}
          </div>}
        </section>}
        <section className="form-section">
          <div className="section-heading"><h2>Pekerjaan &amp; pelanggan</h2>{customers.length > 0 && <button type="button" className="text-button" onClick={() => setPicking('customer')}>Pilih pelanggan</button>}</div>
          <div className="field-grid">
            <label className="full">Judul pekerjaan<input required maxLength={200} value={doc.title} onChange={event => write({ title: event.target.value })} placeholder="Contoh: Fabrikasi kopling mesin bor" /></label>
            <label>Nama pelanggan<input required maxLength={150} value={doc.customer.name} onChange={event => customerField('name', event.target.value)} /></label>
            <label>Nomor WhatsApp<input type="tel" inputMode="tel" maxLength={35} value={doc.customer.phone} onChange={event => customerField('phone', event.target.value)} placeholder="+62" /></label>
            <label>Tanggal dokumen<input type="date" required value={doc.date} onChange={event => write({ date: event.target.value })} /></label>
            {(doc.kind === 'estimate' || doc.kind === 'invoice' || doc.kind === 'balance') &&
              <label>{doc.kind === 'estimate' ? 'Berlaku sampai' : 'Jatuh tempo'}<input type="date" min={doc.date} value={doc.due} onChange={event => write({ due: event.target.value })} /></label>}
            {doc.kind === 'note' && <label>Metode pembayaran<select value={doc.method} onChange={event => write({ method: event.target.value as Method })}>{paymentMethods.map(method => <option key={method}>{method}</option>)}</select></label>}
          </div>
          <details className="expander"><summary>Detail tambahan<ChevronDown size={17} /></summary><div className="field-grid">
            <label className="full">Alamat pelanggan<textarea value={doc.customer.address} maxLength={400} rows={2} onChange={event => customerField('address', event.target.value)} /></label>
            {doc.kind === 'estimate' && <><label>Estimasi pengerjaan<input placeholder="Contoh: 7 hari kerja" value={doc.lead} maxLength={120} onChange={event => write({ lead: event.target.value })} /></label>
              <label className="checkbox"><input type="checkbox" checked={doc.quote} onChange={event => write({ quote: event.target.checked })} /> Gunakan judul Penawaran Harga</label></>}
          </div></details>
        </section>
        {!isSettlement && <section className="form-section items-panel">
          <div className="section-heading"><h2>Item &amp; harga</h2>{savedLines.length > 0 && <button type="button" className="text-button" onClick={() => setPicking('item')}>Pilih item lama</button>}</div>
          <div className="line-list">{doc.lines.map((line, index) => <fieldset className="line-editor" key={line.id} aria-label={'Item ' + (index + 1)}>
            <div className="line-fields">
              <label className="line-name">Jasa atau barang<input required placeholder="Bubut poros penggerak" maxLength={200} value={line.label} onChange={event => patchLine(line.id, { label: event.target.value })} /></label>
              <div className="line-grid">
              <label>Jumlah<input required inputMode="decimal" aria-label={'Jumlah item ' + (index + 1)} pattern="[0-9]{1,6}([.,][0-9]{1,3})?" maxLength={10} value={line.qty} onChange={event => patchLine(line.id, { qty: event.target.value.replace(/[^0-9.,]/g, '') })} /></label>
              <label>Satuan<select aria-label={'Satuan item ' + (index + 1)} value={line.unit} onChange={event => patchLine(line.id, { unit: event.target.value })}>{units.map(unit => <option key={unit}>{unit}</option>)}</select></label>
                <MoneyInput label="Harga satuan" value={line.price} onChange={value => patchLine(line.id, { price: value })} />
              </div>
            </div>
            <details className="expander item-detail"><summary>Spesifikasi teknis<ChevronDown size={15} /></summary><label><span className="sr-only">Spesifikasi teknis</span><textarea maxLength={800} rows={2} placeholder="Material, dimensi, finishing, atau nomor gambar" value={line.detail} onChange={event => patchLine(line.id, { detail: event.target.value })} /></label></details>
            <div className="line-bottom"><strong>{rupiah(lineTotal(line))}</strong><button type="button" className="icon-btn" aria-label={'Hapus item ' + (index + 1)} disabled={doc.lines.length <= 1} onClick={() => write({ lines: doc.lines.filter(item => item.id !== line.id) })}><Trash2 size={16} /></button></div>
          </fieldset>)}</div>
          <button type="button" className="button secondary small add-line" disabled={doc.lines.length >= 100} onClick={() => write({ lines: [...doc.lines, newLine()] })}><Plus size={18} /> Tambah item</button>
        </section>}
        <section className="form-section"><label>Catatan untuk pelanggan<textarea rows={2} placeholder="Contoh: Pengerjaan dimulai setelah DP diterima." maxLength={1200} value={doc.description} onChange={event => write({ description: event.target.value })} /></label></section>
        {!state.profile.name && <div className="setup-banner"><Info size={18} /><div><strong>Nama bengkel diperlukan</strong><p>Isi profil sebelum menerbitkan PDF.</p></div><button type="button" className="button secondary small" onClick={profile}>Atur profil</button></div>}
        <ErrorText error={error} />
        {error.includes('perangkat lain') && <button type="button" className="button secondary small" onClick={onReload}>Muat ulang draf</button>}
        <div className="editor-actions">
          <span className="editor-total"><small>{doc.kind === 'balance' ? 'Sisa tagihan' : 'Total'}</small><strong>{rupiah(doc.kind === 'balance' ? amounts.remaining : amounts.total)}</strong></span>
          <button className="button primary" disabled={busy || !state.profile.name}>Terbitkan <ChevronDown size={15} className="forward"/></button>
        </div>
      </form>
      <aside className="preview-column" aria-label="Pratinjau dokumen">
        <div className="preview-label"><span>Pratinjau dokumen</span><span className="ref">A4</span></div>
        <DocumentPaper doc={doc} state={state} />
      </aside>
    </div>
    {draftMenu && <Dialog title="Opsi draf" onClose={() => setDraftMenu(false)}><div className="choices">
      <button className="choice" onClick={() => { setDraftMenu(false); void persist().catch(() => undefined) }}>Simpan draf</button>
      <button className="choice" onClick={() => { setDraftMenu(false); setDiscard(true) }}>Buang draf</button>
    </div></Dialog>}
    {confirm && <Dialog title={'Terbitkan ' + documentKinds[doc.kind].short.toLowerCase() + '?'} onClose={() => setConfirm(false)} dismissible={!busy}>
      <p className="muted">Periksa penerima dan nominal sebelum menerbitkan PDF.</p>
      <div className="dialog-actions"><button className="button secondary" disabled={busy} onClick={() => setConfirm(false)}>Periksa lagi</button><button className="button primary" disabled={busy} onClick={issue}>{busy ? 'Menerbitkan…' : 'Terbitkan dokumen'}</button></div>
    </Dialog>}
    {discard && <Dialog title="Buang draf?" onClose={() => setDiscard(false)} dismissible={!busy}>
      <p className="muted">Draf ini akan dihapus dari arsip Anda.</p><div className="dialog-actions"><button className="button secondary" disabled={busy} onClick={() => setDiscard(false)}>Batal</button><button className="button danger" disabled={busy} onClick={removeDraft}>Buang draf</button></div>
    </Dialog>}
    {picking === 'customer' && <Picker title="Pilih pelanggan" close={() => setPicking(null)} rows={customers.map((item, index) => ({
      key: index, name: item.name, detail: item.phone, use: () => { write({ customer: { ...item } }); setPicking(null) },
    }))} />}
    {picking === 'item' && <Picker title="Pilih item lama" close={() => setPicking(null)} rows={savedLines.map((item, index) => ({
      key: index, name: item.label, detail: rupiah(item.price) + ' / ' + item.unit, use: () => {
        const lines = current.current.lines
        const filled = { ...item, qty: '1', id: newLine().id }
        write({ lines: lines.length === 1 && !lines[0].label && !lines[0].price ? [filled] : [...lines, filled].slice(0, 100) }); setPicking(null)
      },
    }))} />}
  </main>
}

function Picker({ title, rows, close }: { title: string; rows: { key: number; name: string; detail: string; use: () => void }[]; close: () => void }) {
  const [query, setQuery] = useState('')
  const matching = rows.filter(row => (row.name + ' ' + row.detail).toLowerCase().includes(query.toLowerCase()))
  let children: ReactNode = <p className="muted">Tidak ada hasil.</p>
  if (matching.length) children = matching.map(row => <button className="choice" key={row.key} onClick={row.use}><span><strong>{row.name}</strong><small>{row.detail}</small></span></button>)
  return <Dialog title={title} onClose={close}><input aria-label="Cari" placeholder="Cari…" value={query} onChange={event => setQuery(event.target.value)} /><div className="choices picker-list">{children}</div></Dialog>
}
