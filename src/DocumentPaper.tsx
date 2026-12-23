import type { CSSProperties } from 'react'
import { BUSINESS_NAME } from './branding'
import { currentTemplateVersion, templateStyle, type DocumentTemplate } from './document-templates'
import { balances, formatDate, lineTotal, paperTemplate, paperTitle, rupiah, workshopMark, type Doc, type State } from './model'

function paperColors(id: DocumentTemplate, edition: number): CSSProperties {
  const { ink, muted, accent, rule, fill } = templateStyle(id, edition)
  return { '--doc-ink': ink, '--doc-muted': muted, '--doc-accent': accent, '--doc-rule': rule, '--doc-fill': fill } as CSSProperties
}

export function DocumentPaper({ doc, state }: { doc: Doc; state: State }) {
  const money = balances(doc, state, true)
  const p = money.profile
  const template = paperTemplate(doc)
  const receipt = template && doc.kind === 'receipt'
  const isSettlement = doc.kind === 'balance' || doc.kind === 'receipt'
  const showBalance = doc.kind === 'invoice' || isSettlement
  const showBank = (doc.kind === 'invoice' || doc.kind === 'balance') && money.remaining > 0 && p.account
  const edition = doc.issuedAt ? doc.snapshot?.templateVersion ?? 0 : currentTemplateVersion
  const composed = edition >= 5
  const settled = edition >= 7 && showBalance && !receipt && money.total > 0 && money.remaining === 0
  const due = edition >= 8 && doc.kind === 'estimate' ? '' : doc.due
  const signature = workshopMark(state.profile, 'signature', doc.signoff?.signatureId)
  const stamp = workshopMark(state.profile, 'stamp', doc.signoff?.stampId)
  return <article className="document-paper" aria-label={paperTitle(doc)} data-paper={template ?? undefined} data-edition={edition} data-composed={composed || undefined} style={template ? paperColors(template, edition) : undefined}>
    {composed ? <header className="paper-mast">
      <div className="mast-signature">{p.logo && <img src={p.logo} alt="" />}<span>{p.name || BUSINESS_NAME}</span></div>
      <div className="mast-title"><h2>{paperTitle(doc)}</h2><span className="ref">{doc.number || 'DRAF'}</span></div>
    </header> : <header className="paper-head">
      <div className="paper-brand">{p.logo && <img src={p.logo} alt="" />}<div><strong>{p.name || BUSINESS_NAME}</strong>{(p.address || p.phone) && <small>{[p.address, p.phone].filter(Boolean).join('\n')}</small>}</div></div>
      <div className="paper-type"><h2>{paperTitle(doc)}</h2><span className="ref">{doc.number || 'Draf'}</span></div>
    </header>}
    <div className={'paper-parties' + (composed ? ' paper-details' : '')}>
      {composed && <div><span>Penerbit</span><strong>{p.name || BUSINESS_NAME}</strong>{p.address && <small>{p.address}</small>}{p.phone && <small>{p.phone}</small>}</div>}
      <div><span>Pelanggan</span><strong>{doc.customer.name || 'Nama pelanggan'}</strong>{doc.customer.address && <small>{doc.customer.address}</small>}{doc.customer.phone && <small>{doc.customer.phone}</small>}</div>
      <div><span>Tanggal dokumen</span><strong>{formatDate(doc.date)}</strong>{due && <small>{doc.kind === 'estimate' ? 'Berlaku sampai' : 'Jatuh tempo'} {formatDate(due)}</small>}{money.reference && <small>Ref. {money.reference}</small>}</div>
    </div>
    <div className="paper-subject"><span>Pekerjaan</span><h3>{doc.title || 'Judul pekerjaan'}</h3></div>
    {!isSettlement && <table className="paper-table" role="table"><thead role="rowgroup"><tr role="row"><th scope="col">Uraian</th><th scope="col">Jumlah</th><th scope="col">Harga</th><th scope="col">Subtotal</th></tr></thead><tbody role="rowgroup">
      {doc.lines.map(line => <tr key={line.id} role="row"><td role="cell"><strong>{line.label || 'Item'}</strong>{line.detail && <small>{line.detail}</small>}</td><td role="cell"><span className="paper-cell-label" aria-hidden="true">Jumlah</span>{line.qty} {line.unit}</td><td role="cell"><span className="paper-cell-label" aria-hidden="true">Harga</span>{rupiah(line.price)}</td><td role="cell"><span className="paper-cell-label" aria-hidden="true">Subtotal</span>{rupiah(lineTotal(line))}</td></tr>)}
    </tbody></table>}
    <dl className="paper-totals">
      {showBalance && !receipt && <><div><dt>Nilai transaksi</dt><dd>{rupiah(money.total)}</dd></div>{!settled && <div><dt>Sudah diterima</dt><dd>{rupiah(money.paid)}</dd></div>}</>}
      {receipt && <div><dt>Nilai transaksi</dt><dd>{rupiah(money.total)}</dd></div>}
      <div className="paper-due"><dt>{receipt ? 'Total diterima' : settled || doc.kind === 'note' ? 'Total dibayar' : showBalance ? 'Sisa tagihan' : 'Total estimasi'}</dt><dd>{rupiah(receipt || settled ? money.paid : showBalance ? money.remaining : money.total)}</dd></div>
    </dl>
    {doc.lead && <div className="paper-history"><strong>Estimasi pengerjaan</strong><small>{doc.lead}</small></div>}
    {doc.kind === 'note' && <div className="paper-history"><strong>Metode pembayaran</strong><small>{doc.method}</small></div>}
    {doc.kind === 'receipt' && (!money.history.length ? <div className="paper-history"><strong>Metode pembayaran</strong><small>{doc.method}</small></div> :
      <div className="paper-history"><strong>Riwayat pembayaran</strong>{money.history.map(entry => <small key={entry.id}>{formatDate(entry.date)} · {entry.amount < 0 ? 'Koreksi' : entry.method} · {rupiah(entry.amount)}</small>)}</div>)}
    {showBank && <div className="paper-history"><strong>Rekening pembayaran</strong><small>{[p.bank, p.account, p.accountName].filter(Boolean).join(' · ')}</small></div>}
    {doc.description && <div className="paper-history"><strong>Catatan</strong><small>{doc.description}</small></div>}
    {doc.signoff && <div className="paper-history"><strong>Tanda tangan</strong><small>Penerbit · {doc.signoff.issuer || p.name || BUSINESS_NAME}</small>
      {doc.signoff.counterparty && <small>Pelanggan · {doc.signoff.recipient || doc.customer.name}</small>}
      {(signature || stamp) && <div className="paper-workshop-marks">{signature && <img src={signature.data} alt="Tanda tangan penerbit" />}{stamp && <img src={stamp.data} alt="Stempel bengkel" />}</div>}
      {doc.signoff.meterai && <small>Ruang meterai</small>}
    </div>}
    <footer className="paper-footer"><span>{p.name || BUSINESS_NAME}</span><span className="ref">{doc.number || 'DRAF'}</span></footer>
  </article>
}
