import type { CSSProperties } from 'react'
import { BUSINESS_NAME } from './branding'
import { documentTemplates, type DocumentTemplate } from './document-templates'
import { balances, formatDate, lineTotal, paperTemplate, paperTitle, rupiah, type Doc, type State } from './model'

export function paperColors(id: DocumentTemplate): CSSProperties {
  const { ink, muted, accent, rule, fill } = documentTemplates[id]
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
  return <article className="document-paper" aria-label={paperTitle(doc)} data-paper={template ?? undefined} data-edition={doc.snapshot?.templateVersion ?? (doc.issuedAt ? undefined : 4)} style={template ? paperColors(template) : undefined}>
    <header className="paper-head">
      <div className="paper-brand">{p.logo && <img src={p.logo} alt="" />}<div><strong>{p.name || BUSINESS_NAME}</strong>{(p.address || p.phone) && <small>{[p.address, p.phone].filter(Boolean).join('\n')}</small>}</div></div>
      <div className="paper-type"><h2>{paperTitle(doc)}</h2><span className="ref">{doc.number || 'Draf'}</span></div>
    </header>
    <div className="paper-parties">
      <div><span>Pelanggan</span><strong>{doc.customer.name || 'Nama pelanggan'}</strong>{doc.customer.address && <small>{doc.customer.address}</small>}{doc.customer.phone && <small>{doc.customer.phone}</small>}</div>
      <div><span>Tanggal dokumen</span><strong>{formatDate(doc.date)}</strong>{doc.due && <small>{doc.kind === 'estimate' ? 'Berlaku sampai' : 'Jatuh tempo'} {formatDate(doc.due)}</small>}{money.reference && <small>Ref. {money.reference}</small>}</div>
    </div>
    <div className="paper-subject"><span>Pekerjaan</span><h3>{doc.title || 'Judul pekerjaan'}</h3></div>
    {!isSettlement && <table className="paper-table"><thead><tr><th>Uraian</th><th>Qty</th><th>Harga</th><th>Subtotal</th></tr></thead><tbody>
      {doc.lines.map(line => <tr key={line.id}><td><strong>{line.label || 'Item'}</strong>{line.detail && <small>{line.detail}</small>}</td><td>{line.qty} {line.unit}</td><td>{rupiah(line.price)}</td><td>{rupiah(lineTotal(line))}</td></tr>)}
    </tbody></table>}
    <dl className="paper-totals">
      {showBalance && !receipt && <><div><dt>Nilai transaksi</dt><dd>{rupiah(money.total)}</dd></div><div><dt>Sudah diterima</dt><dd>{rupiah(money.paid)}</dd></div></>}
      {receipt && <div><dt>Nilai transaksi</dt><dd>{rupiah(money.total)}</dd></div>}
      <div className="paper-due"><dt>{receipt ? 'Total diterima' : showBalance ? 'Sisa tagihan' : doc.kind === 'note' ? 'Total dibayar' : 'Total estimasi'}</dt><dd>{rupiah(receipt ? money.paid : showBalance ? money.remaining : money.total)}</dd></div>
    </dl>
    {doc.lead && <div className="paper-history"><strong>Estimasi pengerjaan</strong><small>{doc.lead}</small></div>}
    {doc.kind === 'note' && <div className="paper-history"><strong>Metode pembayaran</strong><small>{doc.method}</small></div>}
    {doc.kind === 'receipt' && (!money.history.length ? <div className="paper-history"><strong>Metode pembayaran</strong><small>{doc.method}</small></div> :
      <div className="paper-history"><strong>Riwayat pembayaran</strong>{money.history.map(entry => <small key={entry.id}>{formatDate(entry.date)} · {entry.amount < 0 ? 'Koreksi' : entry.method} · {rupiah(entry.amount)}</small>)}</div>)}
    {showBank && <div className="paper-history"><strong>Rekening pembayaran</strong><small>{[p.bank, p.account, p.accountName].filter(Boolean).join(' · ')}</small></div>}
    {doc.description && <div className="paper-history"><strong>Catatan</strong><small>{doc.description}</small></div>}
    <footer className="paper-footer"><span>{p.name || BUSINESS_NAME}</span><span className="ref">{doc.number || 'DRAF'}</span></footer>
  </article>
}
