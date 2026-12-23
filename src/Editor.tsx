import { flushSync } from 'react-dom'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowLeft, ArrowRight, ChevronDown, ChevronRight, CircleCheck, Download, Ellipsis, Check, LayoutTemplate, Plus, Signature, Trash2, Upload } from 'lucide-react'
import { balances, defaultSignoff, documentBank, documentKinds, lineTotal, MAX_MONEY, newLine, paperTemplate, paperTitle, paymentMethods, rupiah, today, units, validateIssue, type Customer, type Doc, type Line, type MarkKind, type Profile, type State } from './model'
import { Dialog, ErrorText } from './ui'
import { ChoiceField, DateField } from './Fields'
import { ExportDialog } from './ExportDialog'
import { PrintPreview, usePrintDocument } from './PrintPreview'
import { TemplatePicker } from './TemplatePicker'
import { defaultDocumentTemplate, printEditions, type DocumentTemplate } from './document-templates'
import type { Commit } from './Workspace'
import { changeView } from './motion'

const methodChoices = paymentMethods.map(value => ({ value, label: value }))
const itemLayout = '(max-width: 859px)'
const quantityPattern = '[0-9]{1,6}([.,][0-9]{1,3})?'
const quantityFormat = new RegExp('^' + quantityPattern + '$')

function validQuantity(value: string) {
  const qty = Number(value.replace(',', '.'))
  return quantityFormat.test(value) && qty > 0 && qty <= 100_000
}

function isBlankLine(line: Line) {
  return !line.label && !line.detail && line.qty === '1' && line.unit === 'pcs' && line.price === 0
}

function LineFields({ line, index, update }: { line: Line; index: number; update: (patch: Partial<Line>) => void }) {
  return <>
    <label className="editor-line-name"><span>Jasa atau barang</span><textarea id={'item-' + line.id} rows={1} required placeholder="Nama jasa atau barang" maxLength={200} value={line.label} onChange={event => update({ label: event.target.value.replace(/\r?\n/g, ' ') })} /></label>
    <label className="editor-line-qty"><span>Jumlah</span><input required inputMode="decimal" aria-label={'Jumlah item ' + (index + 1)} pattern={quantityPattern} maxLength={10} value={line.qty} onChange={event => update({ qty: event.target.value.replace(/[^0-9.,]/g, '') })} /></label>
    <ChoiceField className="editor-line-unit" label="Satuan" accessibleLabel={'Satuan item ' + (index + 1)} value={line.unit}
      options={(units.includes(line.unit) ? units : [line.unit, ...units]).map(value => ({ value, label: value }))} onChange={unit => update({ unit })} />
    <div className="editor-line-price"><MoneyInput label="Harga satuan" value={line.price} onChange={value => update({ price: value })} /></div>
  </>
}

function LineDetails({ line, update }: { line: Line; update: (patch: Partial<Line>) => void }) {
  return <details className="expander editor-line-detail" open={useRef(Boolean(line.detail)).current || undefined}>
    <summary>Spesifikasi teknis<ChevronDown size={15} /></summary>
    <label><span className="sr-only">Spesifikasi teknis</span><textarea maxLength={800} rows={2} placeholder="Material, dimensi, finishing, atau nomor gambar" value={line.detail} onChange={event => update({ detail: event.target.value })} /></label>
  </details>
}

function MarkField({ kind, label, marks, selected, uploading, choose, upload }: {
  kind: MarkKind; label: string; marks: Profile['marks']; selected?: string; uploading: MarkKind | null
  choose: (kind: MarkKind, id: string) => void; upload: (kind: MarkKind, file: File) => Promise<void>
}) {
  const options = marks?.filter(mark => mark.kind === kind) ?? []
  const preview = options.find(mark => mark.id === selected)
  return <div className="workshop-mark">
    {options.length ? <ChoiceField label={label} value={selected ?? ''} options={[{ value: '', label: 'Jangan tampilkan' }, ...options.map(mark => ({ value: mark.id, label: mark.name }))]}
      onChange={id => choose(kind, id)} /> : <span className="empty-mark-label">{label}</span>}
    <label className="mark-upload button secondary">
      <Upload size={16} aria-hidden="true" />{uploading === kind ? 'Menyimpan…' : 'Unggah PNG/JPG'}
      <input className="sr-only" type="file" accept="image/png,image/jpeg,.png,.jpg,.jpeg" disabled={Boolean(uploading)}
        aria-label={'Unggah ' + label.toLowerCase()} onChange={event => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file) void upload(kind, file)
        }} />
    </label>
    {preview && <img className="mark-preview" src={preview.data} alt={label + ' terpilih'} />}
  </div>
}

export function MoneyInput({ value, onChange, label }: { value: number; onChange: (value: number) => void; label: string }) {
  return <label><span>{label}</span><span className="amount-field"><span>Rp</span><input inputMode="numeric" placeholder="0" value={value ? new Intl.NumberFormat('id-ID').format(value) : ''} onChange={event => {
    const next = Number(event.target.value.replace(/\D/g, ''))
    if (next <= MAX_MONEY) onChange(next)
  }} /></span></label>
}

export function Editor({ initial, state, customers, savedLines, commit, onBack, onIssued, onReload, registerExit, backLabel, onDeleted }: {
  initial: Doc; state: State; customers: Customer[]; savedLines: Line[]; commit: Commit; onBack: () => void
  onIssued: (doc: Doc) => void; onReload: () => Promise<State | null | void>
  onDeleted: () => void; registerExit: (save: (() => Promise<Doc>) | null) => void; backLabel: string
}) {
  const [doc, setDoc] = useState(initial)
  const [preview, setPreview] = useState(() => location.hash.endsWith('/tinjau'))
  const [notice, setNotice] = useState(initial.version ? 'Draf tersimpan' : '')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [discard, setDiscard] = useState(false)
  const [draftMenu, setDraftMenu] = useState(false)
  const [choosingTemplate, setChoosingTemplate] = useState(false)
  const [compactItems, setCompactItems] = useState(() => window.matchMedia(itemLayout).matches)
  const [itemSheet, setItemSheet] = useState<Line | null>(null)
  const [signoffOpen, setSignoffOpen] = useState(false)
  const [picking, setPicking] = useState<'customer' | 'item' | null>(null)
  const [exporting, setExporting] = useState(false)
  const [uploading, setUploading] = useState<MarkKind | null>(null)
  const [markError, setMarkError] = useState('')
  const previousSignoff = useRef(initial.signoff)
  const print = usePrintDocument(doc, state, preview)
  const form = useRef<HTMLFormElement>(null)
  const focusLine = useRef('')
  const current = useRef(initial)
  const version = useRef(initial.version)
  const changed = useRef(0)
  const saved = useRef(0)
  const pipeline = useRef<Promise<Doc> | null>(null)
  const autosave = useRef<number | undefined>(undefined)
  const mounted = useRef(true)
  useEffect(() => {
    const media = window.matchMedia(itemLayout)
    const resize = () => setCompactItems(media.matches)
    media.addEventListener('change', resize)
    return () => media.removeEventListener('change', resize)
  }, [])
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

  useEffect(() => {
    if (!focusLine.current || preview) return
    document.getElementById('item-' + focusLine.current)?.focus()
    focusLine.current = ''
  }, [doc.lines, preview])

  function showPreview(next: boolean) {
    if (next === preview) return
    const suffix = next ? '/tinjau' : ''
    history.replaceState(history.state, '', location.pathname + location.search + '#dokumen/' + current.current.id + suffix)
    changeView(() => setPreview(next), {
      selector: '.editor-grid', direction: next ? 'forward' : 'backward', after: () => {
        window.scrollTo({ top: 0, behavior: 'instant' })
        document.getElementById(next ? 'review-title' : 'editor-title')?.focus({ preventScroll: true })
      },
    })
  }

  function useTemplate(template: DocumentTemplate) {
    if (template !== paperTemplate(current.current)) write({ template })
    setChoosingTemplate(false)
  }

  async function submit() {
    if (busy || uploading || !form.current) return
    if (preview) { await issue(); return }
    if (!form.current.reportValidity()) return
    if (compactItems && !isSettlement) {
      const invalid = lines.find(line => !line.label.trim() || !validQuantity(line.qty))
      if (invalid || !lines.length) { setItemSheet(invalid ?? newLine()); return }
    }
    setBusy(true); setError('')
    try {
      validateIssue(current.current, state)
      await persist(true)
      showPreview(true)
    } catch (caught) {
      setError((caught as Error).message)
      requestAnimationFrame(() => document.getElementById('editor-error')?.focus({ preventScroll: true }))
    } finally { setBusy(false) }
  }

  function addLine() {
    const line = newLine()
    if (compactItems) { setItemSheet(line); return }
    focusLine.current = line.id
    write({ lines: [...current.current.lines, line] })
  }

  function saveItem(line: Line) {
    const items = current.current.lines
    write({ lines: items.some(item => item.id === line.id) ? items.map(item => item.id === line.id ? line : item)
      : items.length === 1 && isBlankLine(items[0]) ? [line] : [...items, line] })
  }

  function removeItem(id: string) {
    write({ lines: current.current.lines.filter(item => item.id !== id) })
  }

  function chooseMark(kind: MarkKind, id: string) {
    const signoff = current.current.signoff
    if (!signoff) return
    setMarkError('')
    write({ signoff: { ...signoff, [kind === 'signature' ? 'signatureId' : 'stampId']: id || undefined } })
  }

  async function uploadMark(kind: MarkKind, file: File) {
    if (uploading) return
    setUploading(kind)
    setMarkError('')
    try {
      const { prepareWorkshopImage } = await import('./prepare-workshop-image')
      const data = await prepareWorkshopImage(file)
      if (!mounted.current) return
      const result = await commit({ type: 'workshop-mark', kind, name: file.name.replace(/\.[^.]+$/, ''), data })
      const mark = result.profile.marks?.find(item => item.kind === kind && item.data === data)
      if (!mounted.current) return
      if (!mark) throw new Error('Gambar belum tersimpan. Coba unggah kembali.')
      chooseMark(kind, mark.id)
    } catch (caught) {
      if (mounted.current) setMarkError((caught as Error).message)
    } finally {
      if (mounted.current) setUploading(null)
    }
  }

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

  async function persist(force = false): Promise<Doc> {
    window.clearTimeout(autosave.current)
    while (pipeline.current) await pipeline.current
    if (changed.current === saved.current && (!force || version.current)) return { ...current.current, version: version.current }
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

  async function reloadDraft() {
    window.clearTimeout(autosave.current)
    setBusy(true)
    try {
      const next = (await onReload())?.docs.find(item => item.id === current.current.id)
      if (!next || next.issuedAt) throw new Error('Draf ini sudah berubah. Kembali ke arsip untuk membuka versi terbaru.')
      current.current = next
      version.current = next.version
      saved.current = changed.current
      setDoc(next); setError(''); setNotice('Draf dimuat ulang')
    } catch (caught) { setError((caught as Error).message) }
    finally { setBusy(false) }
  }

  async function leave() {
    if (preview) { showPreview(false); return }
    try { await persist(); onBack() } catch { /* Error is visible in the editor. */ }
  }
  async function issue() {
    window.clearTimeout(autosave.current)
    setBusy(true); setError('')
    try {
      while (pipeline.current) await pipeline.current
      const result = await commit({ type: 'issue', doc: current.current, expected: version.current })
      const issued = result.docs.find(item => item.id === current.current.id)
      if (!issued?.issuedAt) throw new Error('Dokumen belum berhasil diterbitkan.')
      onIssued(issued)
    } catch (caught) {
      setError((caught as Error).message)
      showPreview(false)
      requestAnimationFrame(() => document.getElementById('editor-error')?.focus())
    } finally { setBusy(false) }
  }
  async function removeDraft() {
    setBusy(true); setError('')
    window.clearTimeout(autosave.current)
    try {
      while (pipeline.current) await pipeline.current
      if (version.current) await commit({ type: 'discard', id: current.current.id, expected: version.current })
      saved.current = changed.current
      onDeleted()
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
  const bank = documentBank(doc, amounts)
  const source = state.docs.find(item => item.id === doc.source)
  const isSettlement = doc.kind === 'balance' || doc.kind === 'receipt'
  const header = paperTitle(doc)
  const template = paperTemplate(doc) ?? defaultDocumentTemplate
  const shortName = documentKinds[doc.kind].short.toLowerCase()
  const knownInvoices = state.docs.filter(item => item.kind === 'invoice' && item.issuedAt && !item.supersededBy)
  const lines = compactItems && doc.lines.length === 1 && isBlankLine(doc.lines[0]) ? [] : doc.lines
  const signoff = doc.signoff
  const signoffSummary = signoff ? [signoff.issuer || 'Ruang tanda tangan', signoff.signatureId && 'Gambar tanda tangan', signoff.stampId && 'Stempel',
    signoff.counterparty && 'Pelanggan', signoff.meterai && 'Meterai'].filter(Boolean).join(' · ') : 'Tidak ditampilkan'

  return <main className="content editor-page">
    <header className="editor-heading">
      <div className="editor-topline">
        <button className="back" onClick={leave}><ArrowLeft size={17} /> {preview ? 'Edit draf' : backLabel}</button>
        <div className="editor-status"><span className="muted saved-note" role="status">{notice === 'Draf tersimpan' && <CircleCheck size={16} />}{notice || 'Draf baru'}</span><button type="button" className="icon-btn" aria-label="Opsi draf" onClick={() => setDraftMenu(true)}><Ellipsis size={20} /></button></div>
      </div>
      <div className="editor-tools">
        {preview ? <div><h1 tabIndex={-1} id="review-title">Tinjau {shortName}</h1></div>
          : <div><h1 tabIndex={-1} id="editor-title">{doc.revises ? 'Revisi ' + shortName : (initial.version ? 'Edit ' : 'Buat ') + shortName}</h1></div>}
        <button type="button" className="template-control" onClick={() => setChoosingTemplate(true)} aria-label={'Pilih template, saat ini ' + printEditions[template].name} aria-haspopup="dialog">
          <LayoutTemplate size={16} /><span>{printEditions[template].name}</span><ChevronDown size={13} />
        </button>
      </div>
    </header>
    <div className="editor-grid">
      <form className="editor-form" id="document-editor" ref={form} hidden={preview} noValidate
        onSubmit={event => { event.preventDefault(); void submit() }}>
        {isSettlement && !doc.revises && <section className="form-section">
          <h2>Referensi transaksi</h2>
          <ChoiceField label="Invoice sumber" value={doc.source} options={[{ value: '', label: 'Masukkan transaksi secara manual' },
            ...knownInvoices.map(item => ({ value: item.id, label: item.number + ' · ' + item.title }))]} onChange={id => {
            const invoice = knownInvoices.find(item => item.id === id)
            write(invoice ? { source: invoice.id, ledger: invoice.ledger, customer: invoice.customer, title: invoice.title } : { source: '', ledger: doc.id })
          }} />
          {!source && <div className="field-grid manual-amounts">
            <label className="full">Nomor atau referensi transaksi<input required maxLength={100} value={doc.reference} onChange={event => write({ reference: event.target.value })} /></label>
            <MoneyInput label="Total transaksi" value={doc.externalTotal} onChange={value => write({ externalTotal: value })} />
            <MoneyInput label="Sudah diterima" value={doc.externalPaid} onChange={value => write({ externalPaid: value })} />
            {doc.kind === 'receipt' && <ChoiceField label="Metode pembayaran" value={doc.method} options={methodChoices} onChange={method => write({ method })} />}
          </div>}
        </section>}
        <div className="editor-subject"><label><span>Judul pekerjaan</span>
          <textarea required rows={1} maxLength={200} value={doc.title} onChange={event => write({ title: event.target.value.replace(/\r?\n/g, ' ') })} placeholder="Mis. Fabrikasi dudukan pompa" />
        </label></div>
        <section className="form-section invoice-identity" aria-label="Pelanggan dan tanggal">
          <div className="editor-recipient">
            <div className="section-heading"><h2>Pelanggan</h2>{customers.length > 0 && <button type="button" className="text-button" onClick={() => setPicking('customer')}>Dari arsip</button>}</div>
            <label className="recipient-name"><span className="sr-only">Nama pelanggan</span><input required maxLength={150} value={doc.customer.name} onChange={event => customerField('name', event.target.value)} placeholder="Nama pelanggan atau perusahaan" /></label>
            <details className="expander" open={initial.customer.phone || initial.customer.address ? true : undefined}>
              <summary>Kontak &amp; alamat<ChevronDown size={16} /></summary>
              <div className="editor-optional-fields">
                <label>Nomor WhatsApp<input type="tel" inputMode="tel" maxLength={35} value={doc.customer.phone} onChange={event => customerField('phone', event.target.value)} placeholder="+62" /></label>
                <label>Alamat pelanggan<textarea value={doc.customer.address} maxLength={400} rows={2} onChange={event => customerField('address', event.target.value)} /></label>
              </div>
            </details>
          </div>
          <div className="editor-date-fields">
            <DateField label="Tanggal dokumen" value={doc.date} onChange={date => write({ date })} />
            {(doc.kind === 'invoice' || doc.kind === 'balance') &&
              <DateField label="Jatuh tempo" optional min={doc.date} value={doc.due} onChange={due => write({ due })} />}
          </div>
        </section>
        {!isSettlement && <section className="form-section items-panel">
          <div className="section-heading"><div className="item-heading"><h2>Item tagihan</h2><span className="muted">{lines.length} item</span></div>{savedLines.length > 0 && <button type="button" className="text-button" disabled={doc.lines.length >= 100} onClick={() => setPicking('item')}>Dari arsip</button>}</div>
          {compactItems ? lines.length > 0 && <ul className="mobile-item-list">
            {lines.map((line, index) => <li key={line.id}>
              <button type="button" className="mobile-item" aria-haspopup="dialog" onClick={() => setItemSheet(line)}>
                <span className="mobile-item-index" aria-hidden="true">{index + 1}</span>
                <span className="mobile-item-description"><strong>{line.label || 'Item tanpa nama'}</strong>
                  <small>{line.qty || '0'} {line.unit} × {rupiah(line.price)}</small>
                </span>
                <strong className="mobile-item-total">{rupiah(lineTotal(line))}</strong>
                <ChevronRight size={15} aria-hidden="true" />
              </button>
            </li>)}
          </ul> : <div className="editor-item-list">
            <div className="editor-table-head" aria-hidden="true"><span>Uraian</span><span>Jumlah</span><span>Satuan</span><span>Harga satuan</span><span>Subtotal</span><span /></div>
            {lines.map((line, index) => <fieldset className="editor-line" key={line.id} aria-label={'Item ' + (index + 1)}>
              <LineFields line={line} index={index} update={patch => patchLine(line.id, patch)} />
              <output className="editor-line-total" aria-label={'Subtotal item ' + (index + 1)}>{rupiah(lineTotal(line))}</output>
              <button type="button" className="icon-btn editor-line-delete" aria-label={'Hapus item ' + (index + 1)} disabled={lines.length <= 1} onClick={() => {
                const nearby = lines[index + 1] ?? lines[index - 1]
                removeItem(line.id)
                requestAnimationFrame(() => document.getElementById('item-' + nearby?.id)?.focus({ preventScroll: true }))
              }}><Trash2 size={16} /></button>
              <LineDetails line={line} update={patch => patchLine(line.id, patch)} />
            </fieldset>)}
          </div>}
          <button type="button" className="text-button editor-add" disabled={doc.lines.length >= 100} onClick={addLine}><Plus size={18} /> Tambah item</button>
        </section>}
        {(doc.kind === 'invoice' || doc.kind === 'note') && <section className="form-section editor-payment">
          <h2>Pembayaran</h2>
          {doc.kind === 'invoice' && <label className="checkbox"><input type="checkbox" checked={doc.paidOnIssue === true} onChange={event => write({ paidOnIssue: event.target.checked, paymentDate: doc.paymentDate || today() })} /> Catat lunas saat diterbitkan</label>}
          {(doc.kind === 'note' || doc.paidOnIssue) && <div className="field-grid">
            <ChoiceField label="Metode pembayaran" value={doc.method} options={methodChoices} onChange={method => write({ method })} />
            <DateField label="Tanggal pembayaran" max={today()} value={doc.paymentDate || doc.date} onChange={paymentDate => write({ paymentDate })} />
          </div>}
        </section>}
        {bank && <div className="editor-bank">
          <strong>{bank.title} pada dokumen</strong><span>{bank.account}{bank.holder && ' · a.n. ' + bank.holder}</span>
        </div>}
        {!bank && (doc.kind === 'invoice' || doc.kind === 'balance') && <p className="editor-bank muted">Isi nomor rekening di Pengaturan untuk menampilkannya di dokumen.</p>}
        <section className="form-section editor-signoff" aria-label="Pengesahan dokumen">
          <button type="button" className="signoff-summary" aria-haspopup="dialog" onClick={() => { setMarkError(''); setSignoffOpen(true) }}>
            <Signature size={19} aria-hidden="true" />
            <span><strong>Tanda tangan &amp; meterai</strong><small>{signoffSummary}</small></span>
            <ChevronRight size={16} aria-hidden="true" />
          </button>
        </section>
        <section className="form-section editor-notes">
          <details className="expander" open={Boolean(initial.description || initial.lead || initial.quote) || undefined}>
            <summary>{doc.kind === 'estimate' ? 'Catatan & estimasi pengerjaan' : 'Catatan untuk pelanggan'}<ChevronDown size={17} /></summary>
            <div className="editor-optional-fields">
              <label>Catatan untuk pelanggan<textarea rows={2} placeholder="Contoh: Pengerjaan dimulai setelah DP diterima." maxLength={1200} value={doc.description} onChange={event => write({ description: event.target.value })} /></label>
              {doc.kind === 'estimate' && <><label>Estimasi pengerjaan<input placeholder="Contoh: 7 hari kerja" value={doc.lead} maxLength={120} onChange={event => write({ lead: event.target.value })} /></label>
                <label className="checkbox"><input type="checkbox" checked={doc.quote} onChange={event => write({ quote: event.target.checked })} /> Gunakan judul Penawaran Harga</label></>}
            </div>
          </details>
        </section>
      </form>
      {preview && <section className="editor-preview" aria-label="Pratinjau dokumen">
        <div className="preview-label"><span>{header} <span className="ref">· Draf</span></span>
          <button type="button" className="text-button draft-pdf-link" disabled={!print.file && !print.error} onClick={() => print.error ? print.retry() : setExporting(true)}><Download size={16} /> {print.error ? 'Coba lagi' : 'Ekspor draf'}</button>
        </div>
        {print.error ? <ErrorText error={print.error} /> : <PrintPreview doc={doc} state={state} file={print.file} />}
        {exporting && print.file && <ExportDialog source={print.file} onClose={() => setExporting(false)} />}
      </section>}
    </div>
    {error && <div id="editor-error" className="editor-error" tabIndex={-1}>
      <ErrorText error={error} />
      {error.includes('perangkat lain') && <button type="button" className="button secondary small" onClick={reloadDraft} disabled={busy}>Muat ulang draf</button>}
    </div>}
    <div className="editor-actions"><div className="editor-actions-inner">
      <span className="editor-total"><small>{doc.kind === 'balance' ? 'Sisa tagihan' : doc.kind === 'receipt' || doc.kind === 'note' ? 'Total dibayar' : 'Total dokumen'}</small><strong>{rupiah(doc.kind === 'balance' ? amounts.remaining : amounts.total)}</strong></span>
      <button className="button primary" form="document-editor" type="submit" disabled={busy || Boolean(uploading)}>{busy ? preview ? 'Menerbitkan…' : 'Menyimpan…' : preview ? 'Terbitkan ' + shortName : 'Tinjau dokumen'}{preview ? <Check size={17} /> : <ArrowRight size={16} />}</button>
    </div></div>
    {itemSheet && <ItemSheet initial={itemSheet} index={lines.findIndex(line => line.id === itemSheet.id)} count={lines.length}
      onClose={() => setItemSheet(null)} save={saveItem} remove={() => removeItem(itemSheet.id)} />}
    {signoffOpen && <Dialog title="Tanda tangan & meterai" className="editor-sheet signoff-sheet" fitKeyboard onClose={() => setSignoffOpen(false)}>
      {dismiss => <>
        <div className="editor-sheet-body">
          <label className="signoff-option"><span>Tampilkan tanda tangan</span><input type="checkbox" role="switch" checked={Boolean(signoff)}
            onChange={event => {
              if (signoff) previousSignoff.current = signoff
              write({ signoff: event.target.checked ? previousSignoff.current ?? { ...defaultSignoff } : undefined })
            }} /></label>
          {signoff && <>
            <label>Nama penanda tangan<input value={signoff.issuer} placeholder="Nama penerbit" maxLength={100} onChange={event => write({ signoff: { ...signoff, issuer: event.target.value } })} /></label>
            <div className="workshop-marks">
              <MarkField kind="signature" label="Gambar tanda tangan" marks={state.profile.marks} selected={signoff.signatureId} uploading={uploading} choose={chooseMark} upload={uploadMark} />
              <MarkField kind="stamp" label="Stempel bengkel" marks={state.profile.marks} selected={signoff.stampId} uploading={uploading} choose={chooseMark} upload={uploadMark} />
            </div>
            <ErrorText error={markError} />
            <div className="signoff-options">
              <label className="signoff-option"><span>Tanda tangan pelanggan</span><input type="checkbox" role="switch" checked={signoff.counterparty}
                onChange={event => write({ signoff: { ...signoff, counterparty: event.target.checked } })} /></label>
              {signoff.counterparty && <label>Nama penanda tangan pelanggan<input value={signoff.recipient} placeholder={doc.customer.name || 'Nama pelanggan'} maxLength={100} onChange={event => write({ signoff: { ...signoff, recipient: event.target.value } })} /></label>}
              <label className="signoff-option"><span>Sisakan ruang meterai</span><input type="checkbox" role="switch" checked={signoff.meterai}
                onChange={event => write({ signoff: { ...signoff, meterai: event.target.checked } })} /></label>
              {signoff.meterai && <small className="muted">Ruang untuk meterai fisik setelah dicetak atau e-Meterai pada PDF.</small>}
            </div>
          </>}
        </div>
        <div className="editor-sheet-footer"><button type="button" className="button primary" onClick={dismiss}>Selesai</button></div>
      </>}
    </Dialog>}
    {choosingTemplate && <TemplatePicker current={template} apply={useTemplate} close={() => setChoosingTemplate(false)} doc={doc} state={state} />}
    {draftMenu && <Dialog title="Opsi draf" onClose={() => setDraftMenu(false)}><div className="choices">
      <button className="choice" onClick={() => { setDraftMenu(false); void persist(true).catch(() => undefined) }}>Simpan draf</button>
      <button className="choice" onClick={() => { setDraftMenu(false); setDiscard(true) }}>Hapus draf</button>
    </div></Dialog>}
    {discard && <Dialog title="Hapus draf?" onClose={() => setDiscard(false)} dismissible={!busy}>
      <p className="muted">Draf ini akan dihapus dari arsip Anda.</p><div className="dialog-actions"><button className="button secondary" disabled={busy} onClick={() => setDiscard(false)}>Batal</button><button className="button danger" disabled={busy} onClick={removeDraft}>Hapus draf</button></div>
    </Dialog>}
    {picking === 'customer' && <Picker title="Pilih pelanggan" close={() => setPicking(null)} rows={customers.map((item, index) => ({
      key: index, name: item.name, detail: item.phone, use: () => { write({ customer: { ...item } }); setPicking(null) },
    }))} />}
    {picking === 'item' && <Picker title="Pilih item lama" close={() => setPicking(null)} rows={savedLines.map((item, index) => ({
      key: index, name: item.label, detail: rupiah(item.price) + ' / ' + item.unit, use: () => {
        const filled = { ...item, qty: '1', id: newLine().id }
        setPicking(null)
        if (compactItems) setItemSheet(filled)
        else { focusLine.current = filled.id; saveItem(filled) }
      },
    }))} />}
  </main>
}

function ItemSheet({ initial, index, count, onClose, save, remove }: {
  initial: Line; index: number; count: number; onClose: () => void; save: (line: Line) => void; remove: () => void
}) {
  const [line, setLine] = useState(initial)
  const [itemIndex, setItemIndex] = useState(index === -1 ? count : index)
  const [available, setAvailable] = useState(100 - count - (index === -1 ? 1 : 0))
  const [existing, setExisting] = useState(index !== -1)
  const [confirmRemove, setConfirmRemove] = useState(false)
  const [error, setError] = useState('')
  const update = (patch: Partial<Line>) => { setLine(value => ({ ...value, ...patch })); setError('') }

  return <Dialog title={existing ? 'Edit item ' + (itemIndex + 1) : 'Tambah item'} className="editor-sheet item-sheet" fitKeyboard onClose={onClose}>
    {dismiss => <form className="editor-sheet-form" onSubmit={event => {
      event.preventDefault()
      if (!line.label.trim()) { setError('Isi nama jasa atau barang.'); return }
      if (!validQuantity(line.qty)) { setError('Jumlah harus lebih dari 0 dan maksimal 100.000.'); return }
      save({ ...line, label: line.label.trim() })
      const submitter = (event.nativeEvent as SubmitEvent).submitter
      if (submitter?.getAttribute('value') !== 'next') { dismiss(); return }
      const next = newLine()
      flushSync(() => {
        setLine(next); setItemIndex(100 - available); setAvailable(value => value - 1); setExisting(false); setConfirmRemove(false)
      })
      const field = document.getElementById('item-' + next.id)
      field?.closest('.editor-sheet-body')?.scrollTo({ top: 0, behavior: 'instant' })
      field?.focus({ preventScroll: true })
    }}>
      <div className="editor-sheet-body">
        <ErrorText error={error} />
        <div className="item-editor-fields">
          <LineFields line={line} index={itemIndex} update={update} />
          <div className="item-sheet-total"><small>Subtotal item</small><output>{rupiah(lineTotal(line))}</output></div>
        </div>
        <LineDetails key={line.id} line={line} update={update} />
        {existing && <div className="remove-item-controls">
          <button type="button" className="text-button" onClick={() => {
            if (confirmRemove) { remove(); dismiss() }
            else setConfirmRemove(true)
          }}><Trash2 size={16} aria-hidden="true" />{confirmRemove ? 'Ya, hapus item' : 'Hapus item'}</button>
          {confirmRemove && <button className="text-button" type="button" onClick={() => setConfirmRemove(false)}>Batal</button>}
        </div>}
      </div>
      <div className="editor-sheet-footer">
        <button type="submit" className="button primary">Simpan item</button>
        {available > 0 && <button type="submit" value="next" className="button secondary">Simpan &amp; tambah</button>}
      </div>
    </form>}
  </Dialog>
}

function Picker({ title, rows, close }: { title: string; rows: { key: number; name: string; detail: string; use: () => void }[]; close: () => void }) {
  const [query, setQuery] = useState('')
  const matching = rows.filter(row => (row.name + ' ' + row.detail).toLowerCase().includes(query.toLowerCase()))
  let children: ReactNode = <p className="muted">Tidak ada hasil.</p>
  if (matching.length) children = matching.map(row => <button className="choice" key={row.key} onClick={row.use}><span><strong>{row.name}</strong><small>{row.detail}</small></span></button>)
  return <Dialog title={title} onClose={close}><input aria-label="Cari" placeholder="Cari…" value={query} onChange={event => setQuery(event.target.value)} /><div className="choices picker-list">{children}</div></Dialog>
}
