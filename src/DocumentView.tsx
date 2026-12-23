import { useState, type FormEvent } from 'react'
import { Archive, ArchiveRestore, ArrowLeft, Landmark, Check, Copy, Download, Ellipsis, FilePenLine, FilePlus2, Link2, MessageCircle, Share2, Trash2, Wallet } from 'lucide-react'
import { activeInvoice, balances, canRemoveIssued, currentPaid, formatDate, ledgerEntries, normalizedPhone, paperTemplate, paperTitle, paymentMethods, removableExample, rupiah, today, type Doc, type Method, type State } from './model'
import { Dialog, ErrorText, KindIcon, Status } from './ui'
import { ChoiceField, DateField } from './Fields'
import { templateStyle } from './document-templates'
import { ExportDialog } from './ExportDialog'
import { PrintPreview, usePrintDocument } from './PrintPreview'
import { nextDocument } from './ledger'
import { MoneyInput } from './Editor'
import type { Commit } from './Workspace'

export function DocumentView({ doc, state, commit, onBack, onDuplicate, onRevise, onCreate, onInvoice, open, onNotice, backLabel, onDeleted }: {
  doc: Doc; state: State; commit: Commit; onBack: () => void; onDuplicate: () => void; onRevise: () => void
  onCreate: (kind: 'balance' | 'receipt') => void; onInvoice: () => void; open: (doc: Doc) => void; onNotice: (message: string) => void; backLabel: string; onDeleted: () => void
}) {
  const { file, error: pdfError, retry } = usePrintDocument(doc, state)
  const [shareDialog, setShareDialog] = useState(false)
  const [options, setOptions] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [archiveDialog, setArchiveDialog] = useState<'archive' | 'delete' | 'example' | 'bank' | null>(null)
  const [payment, setPayment] = useState(false)
  const [reverse, setReverse] = useState('')
  const [reason, setReason] = useState('')
  const [failure, setFailure] = useState('')
  const [busy, setBusy] = useState(false)
  const canAttachBank = Boolean(doc.snapshot && !doc.snapshot.profile.account && state.profile.account)
  const isExample = Boolean(removableExample(doc, state))
  const isDeleting = archiveDialog === 'delete' || archiveDialog === 'example'
  const invoice = activeInvoice(state, doc.ledger)
  const unpaid = balances(invoice ?? doc, state).remaining
  const paid = currentPaid(state, doc.ledger)
  const template = paperTemplate(doc)
  const canPay = !doc.supersededBy && (doc.kind === 'invoice' || doc.kind === 'estimate') && unpaid > 0
  const related = state.docs.filter(item => item.id !== doc.id && item.ledger === doc.ledger)
  const history = ledgerEntries(state, doc.ledger).slice().reverse()
  const phone = normalizedPhone(doc.customer.phone)
  const message = 'Halo ' + doc.customer.name + ', berikut ' + paperTitle(doc).toLowerCase() + ' ' + doc.number + ' untuk ' + doc.title + '. Terima kasih.'
  const waHref = (phone.length > 7 ? 'https://wa.me/' + phone : 'https://wa.me/') + '?text=' + encodeURIComponent(message)
  const showLedger = doc.kind === 'invoice' || doc.kind === 'estimate' || doc.kind === 'note'
  const shareReady = Boolean(file)
  const showBalance = doc.kind === 'invoice' && !doc.supersededBy && paid > 0 && unpaid > 0
  const showReceipt = doc.kind === 'invoice' && !doc.supersededBy && paid > 0 && unpaid === 0
  const canConvert = doc.kind === 'estimate' && !doc.supersededBy
  const balanceDocument = showBalance ? nextDocument(state, doc, 'balance') : undefined
  const receiptDocument = showReceipt ? nextDocument(state, doc, 'receipt') : undefined
  const invoiceDocument = canConvert ? nextDocument(state, doc, 'invoice') : undefined

  function download() {
    if (!file) return
    const url = URL.createObjectURL(file)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = file.name
    anchor.click()
    setTimeout(() => URL.revokeObjectURL(url), 30_000)
  }
  async function share() {
    if (file && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: doc.number }); return }
      catch (caught) { if ((caught as Error).name === 'AbortError') return }
    }
    setShareDialog(true)
  }
  async function copyMessage() {
    try { await navigator.clipboard.writeText(message); onNotice('Pesan disalin.') }
    catch { onNotice('Salin teks dari kotak pesan WhatsApp.') }
  }
  async function correct(event: FormEvent) {
    event.preventDefault()
    setBusy(true); setFailure('')
    try { await commit({ type: 'reverse', entryId: reverse, reason }); setReverse(''); onNotice('Koreksi pembayaran tercatat.') }
    catch (caught) { setFailure((caught as Error).message) }
    finally { setBusy(false) }
  }

  async function updateArchive() {
    setBusy(true); setFailure('')
    try {
      const action = archiveDialog === 'bank' ? 'attach-bank' : archiveDialog === 'example' ? 'remove-example' :
        archiveDialog === 'delete' ? 'delete' : doc.archivedAt ? 'restore' : 'archive'
      await commit({ type: action, id: doc.id, expected: doc.version })
      setArchiveDialog(null)
      if (isDeleting) onDeleted()
      else onNotice(action === 'attach-bank' ? 'Rekening ditambahkan ke dokumen.' : doc.archivedAt ? 'Dokumen dikembalikan ke daftar.' : 'Dokumen dipindahkan ke Diarsipkan.')
    } catch (caught) { setFailure((caught as Error).message) }
    finally { setBusy(false) }
  }

  return <main className="content detail-page">
    <button className="back" onClick={onBack}><ArrowLeft size={17} /> {backLabel}</button>
    <div className="page-heading detail-heading">
      <div className="detail-identity"><div className="detail-kicker"><span className="ref">{doc.number}</span><Status doc={doc} state={state} />{doc.archivedAt && <span className="status neutral">Diarsipkan</span>}</div><h1>{doc.title}</h1><p className="muted">{doc.customer.name} · {paperTitle(doc)}</p></div>
      <div className="detail-buttons">
        <button className="icon-btn outline" onClick={() => setOptions(true)} aria-label="Aksi lainnya"><Ellipsis size={20} /></button>
        {canPay && <button className="button secondary detail-pay-mobile" onClick={() => setPayment(true)}><Wallet size={16} /> Catat bayar</button>}
        <button className="button primary" onClick={() => setExporting(true)} disabled={!shareReady}><Download size={17} /> Ekspor</button>
      </div>
    </div>
    {pdfError && <div className="print-error"><ErrorText error={pdfError} /><button type="button" className="text-button" onClick={retry}>Coba lagi</button></div>}
    <div className={'detail-grid' + (showLedger ? '' : ' paper-first')}>
      <aside className="detail-aside">
        {showLedger && <section className="detail-section">
          <div className="ledger-head"><h2>Pembayaran</h2></div>
          <div className="balance-hero"><span>Sisa tagihan</span><strong className="num">{rupiah(unpaid)}</strong></div>
          <dl className="payment-summary">
            <div><dt>Nilai dokumen</dt><dd className="num">{rupiah(balances(doc, state).total)}</dd></div>
            <div><dt>Sudah diterima</dt><dd className="num">{rupiah(paid)}</dd></div>
          </dl>
          {(showBalance || canPay || showReceipt || canConvert) && <div className="payment-links">
            {showBalance && <button className="text-button" onClick={() => onCreate('balance')}><FilePlus2 size={17} /> {balanceDocument?.issuedAt ? 'Buka tagihan sisa' : 'Buat tagihan sisa'}</button>}
            {canPay && <button className="button secondary ledger-pay-action" onClick={() => setPayment(true)}><Wallet size={17} /> {doc.kind === 'estimate' ? 'Catat uang muka' : 'Catat pembayaran'}</button>}
            {showReceipt && <button className="button secondary" onClick={() => onCreate('receipt')}><Check size={16} /> {receiptDocument?.issuedAt ? 'Buka bukti lunas' : 'Buat bukti lunas'}</button>}
            {canConvert && <button className="button secondary" onClick={onInvoice}><FilePlus2 size={16} /> {invoiceDocument?.issuedAt ? 'Buka invoice' : invoiceDocument ? 'Lanjutkan invoice' : 'Buat invoice'}</button>}
          </div>}
        </section>}
        {!!history.length && showLedger && <section className="detail-section">
          <div className="ledger-head"><h2>Riwayat pembayaran</h2></div><div className="payment-history">{history.map(entry => {
            const corrected = state.entries.some(other => other.reverses === entry.id)
            return <div key={entry.id}><span><strong className="num">{rupiah(entry.amount)}</strong><small>{formatDate(entry.date)} · {entry.amount < 0 ? 'Koreksi' : entry.method}{corrected ? ' · Dikoreksi' : ''}</small>{entry.note && <small>{entry.note}</small>}</span>
              {entry.amount > 0 && !corrected && !doc.supersededBy && <button className="text-button" onClick={() => { setReason(''); setReverse(entry.id); setFailure('') }}>Koreksi</button>}</div>
          })}</div>
        </section>}
        {!!related.length && <section className="detail-section">
          <div className="ledger-head"><h2>Dokumen terkait</h2></div><div className="related-list">{related.map(item => <button key={item.id} onClick={() => open(item)}>
            <Link2 size={16} /><span><strong>{paperTitle(item)}</strong><small className="ref">{item.number || 'Draf'}</small></span>
          </button>)}</div>
        </section>}
      </aside>
      <div className="detail-paper"><div className="preview-label"><span>{template ? templateStyle(template, doc.snapshot?.templateVersion ?? 0).name : doc.snapshot?.templateVersion ? 'Dokumen terbit' : 'Isi dokumen · format lama'}</span><span className="ref">A4</span></div>
        {!pdfError && <PrintPreview doc={doc} state={state} file={file} />}
      </div>
    </div>
    {options && <Dialog title="Aksi dokumen" onClose={() => setOptions(false)}><div className="choices">
      <button className="choice" onClick={() => { setOptions(false); void share() }} disabled={!file}><Share2 size={18} /> <strong>Bagikan PDF</strong></button>
      <button className="choice" onClick={() => { setOptions(false); onDuplicate() }}><Copy size={18} /> <strong>Duplikasi sebagai draf</strong></button>
      {!doc.supersededBy && doc.kind !== 'note' && <button className="choice" onClick={() => { setOptions(false); onRevise() }}><FilePenLine size={18} /> <strong>Buat revisi</strong></button>}
      <button className="choice" onClick={() => { setOptions(false); setFailure(''); setArchiveDialog('archive') }}>
        {doc.archivedAt ? <ArchiveRestore size={18} /> : <Archive size={18} />} <strong>{doc.archivedAt ? 'Kembalikan ke daftar' : 'Arsipkan dokumen'}</strong>
      </button>
      {canAttachBank && <button className="choice" onClick={() => { setOptions(false); setFailure(''); setArchiveDialog('bank') }}>
        <Landmark size={18} /><strong>Tambahkan rekening</strong>
      </button>}
      {isExample && <button className="choice" onClick={() => { setOptions(false); setFailure(''); setArchiveDialog('example') }}>
        <Trash2 size={18} /><strong>Hapus data contoh</strong>
      </button>}
      {canRemoveIssued(doc, state) && <button className="choice" onClick={() => { setOptions(false); setFailure(''); setArchiveDialog('delete') }}>
        <Trash2 size={18} /><strong>Hapus permanen</strong>
      </button>}
    </div></Dialog>}
    {archiveDialog && <Dialog title={archiveDialog === 'bank' ? 'Tambahkan rekening?' : archiveDialog === 'example' ? 'Hapus data contoh?' : archiveDialog === 'delete' ? 'Hapus dokumen permanen?' : doc.archivedAt ? 'Kembalikan dokumen?' : 'Arsipkan dokumen?'} onClose={() => setArchiveDialog(null)} dismissible={!busy}>
      <p className="muted">{archiveDialog === 'bank' ? 'Rekening dari Pengaturan akan disalin ke dokumen ini.' :
        archiveDialog === 'example' ? 'Invoice contoh dan uang muka contohnya akan dihapus dari ruang kerja.' : archiveDialog === 'delete' ? 'Dokumen ' + doc.number + ' akan dihapus permanen. Nomor dokumen yang sudah terbit tetap tercatat dalam urutan penomoran.' : doc.archivedAt ? 'Dokumen akan kembali ke daftar utama.' : 'Dokumen akan dipindahkan ke tab Diarsipkan. Pembayaran dan tautan dengan dokumen lain tetap tercatat.'}</p>
      {archiveDialog === 'bank' && <p className="ref">{[state.profile.bank, state.profile.account, state.profile.accountName].filter(Boolean).join(' · ')}</p>}
      <ErrorText error={failure} />
      <div className="dialog-actions"><button className="button secondary" disabled={busy} onClick={() => setArchiveDialog(null)}>Batal</button>
        <button className={'button ' + (isDeleting ? 'danger' : 'primary')} disabled={busy} onClick={() => void updateArchive()}>
          {busy ? 'Menyimpan…' : archiveDialog === 'bank' ? 'Tambahkan rekening' : isDeleting ? 'Hapus permanen' : doc.archivedAt ? 'Kembalikan' : 'Arsipkan'}
        </button></div>
    </Dialog>}
    {exporting && file && <ExportDialog source={file} onClose={() => setExporting(false)} />}
    {shareDialog && <Dialog title="Bagikan dokumen" onClose={() => setShareDialog(false)}>
      <p className="muted">Unduh PDF, lalu lampirkan file ke chat WhatsApp.</p>
      <textarea readOnly rows={3} aria-label="Pesan WhatsApp" value={message} />
      <div className="share-actions"><button className="button secondary" onClick={download} disabled={!file}><Download size={17} /> Unduh PDF</button>
        <a className="button primary" href={waHref} target="_blank" rel="noreferrer"><MessageCircle size={17} /> Buka WhatsApp</a><button className="text-button" onClick={copyMessage}>Salin pesan</button></div>
    </Dialog>}
    {payment && <PaymentDialog doc={doc} commit={commit} remaining={unpaid} paid={paid} onClose={() => setPayment(false)} onSaved={() => { setPayment(false); onNotice('Pembayaran tercatat.') }} />}
    {reverse && <Dialog title="Koreksi pembayaran" onClose={() => setReverse('')} dismissible={!busy}>
      <form className="dialog-form" onSubmit={correct}><p className="muted">Koreksi menambah catatan pembalik dan menghitung ulang saldo.</p>
        <label>Alasan koreksi<textarea required maxLength={400} value={reason} onChange={event => setReason(event.target.value)} /></label><ErrorText error={failure} />
        <div className="dialog-actions"><button className="button secondary" type="button" onClick={() => setReverse('')} disabled={busy}>Batal</button><button className="button primary" disabled={busy}>Simpan koreksi</button></div></form>
    </Dialog>}
  </main>
}

function PaymentDialog({ doc, remaining, paid, commit, onClose, onSaved }: { doc: Doc; remaining: number; paid: number; commit: Commit; onClose: () => void; onSaved: () => void }) {
  const [amount, setAmount] = useState(paid ? remaining : 0)
  const [method, setMethod] = useState<Method>('Transfer')
  const [date, setDate] = useState(today())
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true); setError('')
    try { await commit({ type: 'payment', docId: doc.id, amount, method, date, note }); onSaved() }
    catch (caught) { setError((caught as Error).message) }
    finally { setBusy(false) }
  }
  return <Dialog title="Catat pembayaran" onClose={onClose} dismissible={!busy}>
    <form className="dialog-form" onSubmit={submit}>
      <div className="payment-remaining"><span>Sisa yang dapat dibayar</span><strong>{rupiah(remaining)}</strong></div>
      <MoneyInput label="Nominal diterima" value={amount} onChange={setAmount} />
      <div className="field-grid"><ChoiceField label="Metode pembayaran" value={method} options={paymentMethods.map(value => ({ value, label: value }))} onChange={setMethod} />
        <DateField label="Tanggal diterima" value={date} max={today()} onChange={setDate} /></div>
      <label>Catatan <small className="optional">Opsional</small><textarea rows={2} maxLength={400} value={note} onChange={event => setNote(event.target.value)} /></label>
      <ErrorText error={error} /><div className="dialog-actions"><button className="button secondary" type="button" onClick={onClose} disabled={busy}>Batal</button><button className="button primary" disabled={busy || amount <= 0 || amount > remaining}>{busy ? 'Mencatat…' : 'Simpan pembayaran'}</button></div>
    </form>
  </Dialog>
}
