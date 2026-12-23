import { archivedValue } from './ledger.ts'
import { balances, paperTitle, statusFor, type State } from './model.ts'

function csvCell(value: string | number) {
  if (typeof value === 'number') return String(value)
  const text = value.replace(/\r?\n|\r/g, '\r\n').replace(/\t/g, ' ').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '').trim()
  const safe = /^[=+@\-]/.test(text) ? "'" + text : text
  return '"' + safe.replaceAll('"', '""') + '"'
}

export const archiveColumns = ['Nomor', 'Jenis dokumen', 'Tanggal dokumen', 'Pelanggan', 'Pekerjaan', 'Status', 'Nilai (IDR)', 'Diterima (IDR)', 'Sisa (IDR)']

export function archiveRows(state: State) {
  return state.docs.filter(doc => doc.issuedAt).map(doc => {
    const { paid, remaining } = balances(doc, state, Boolean(doc.supersededBy))
    return [doc.number, paperTitle(doc), doc.date, doc.customer.name, doc.title, statusFor(doc, state),
      archivedValue(doc, state), paid, remaining] as const
  })
}

export function archiveCsv(state: State, delimiter: ',' | ';' = ',') {
  return '\uFEFF' + [archiveColumns, ...archiveRows(state)].map(row => row.map(csvCell).join(delimiter)).join('\r\n') + '\r\n'
}
