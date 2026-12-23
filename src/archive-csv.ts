import { archivedValue } from './ledger.ts'
import { balances, paperTitle, statusFor, type State } from './model.ts'

function csvCell(value: string | number) {
  if (typeof value === 'number') return String(value)
  const text = value.replace(/[\r\n\t]+/g, ' ').trim()
  const safe = /^[=+@\-]/.test(text) ? "'" + text : text
  return '"' + safe.replaceAll('"', '""') + '"'
}

export function archiveCsv(state: State) {
  const columns = ['Nomor', 'Jenis dokumen', 'Tanggal', 'Pelanggan', 'Pekerjaan', 'Status', 'Nilai (IDR)', 'Diterima (IDR)', 'Sisa (IDR)']
  const records = state.docs.filter(doc => doc.issuedAt).map(doc => {
    const { paid, remaining } = balances(doc, state, Boolean(doc.supersededBy))
    return [doc.number, paperTitle(doc), doc.date, doc.customer.name, doc.title, statusFor(doc, state),
      archivedValue(doc, state), paid, remaining]
  })
  return '\uFEFF' + [columns, ...records].map(row => row.map(csvCell).join(';')).join('\r\n') + '\r\n'
}
