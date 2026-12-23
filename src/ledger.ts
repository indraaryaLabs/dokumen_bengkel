import { activeInvoice, balances, documentKinds, normalizedPhone, paperTitle, sameSettlement, statusFor, today, type Doc, type Entry, type Kind, type State } from './model.ts'

export type Filter = 'Semua' | 'Draf' | 'Perlu ditagih' | 'Jatuh tempo' | 'Lunas' | 'Diarsipkan'
export const filters: Filter[] = ['Semua', 'Draf', 'Perlu ditagih', 'Jatuh tempo', 'Lunas', 'Diarsipkan']

export function archivedValue(doc: Doc, state: State) {
  const amounts = balances(doc, state, Boolean(doc.supersededBy))
  return doc.kind === 'balance' ? (doc.snapshot?.remaining ?? amounts.remaining) : amounts.total
}

export function filterArchive(state: State, search: string, filter: Filter, kind: Kind | '') {
  const terms = search.trim().toLowerCase().split(/\s+/).filter(Boolean)
  return state.docs.filter(doc => {
    if (Boolean(doc.archivedAt) !== (filter === 'Diarsipkan')) return false
    const status = statusFor(doc, state)
    const dueStates = ['Belum lunas', 'Sebagian dibayar', 'Lewat tempo']
    const matches = filter === 'Semua' || filter === 'Diarsipkan' || filter === status ||
      (filter === 'Perlu ditagih' && doc.kind === 'invoice' && dueStates.includes(status)) ||
      (filter === 'Jatuh tempo' && doc.kind === 'invoice' && status === 'Lewat tempo')
    const content = [
      doc.number, doc.title, doc.customer.name, doc.customer.phone, normalizedPhone(doc.customer.phone),
      paperTitle(doc), documentKinds[doc.kind].short,
    ].join(' ').toLowerCase()
    return matches && (!kind || kind === doc.kind) && terms.every(term => content.includes(term))
  }).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}

export function invoiceQueue(state: State) {
  return state.docs
    .filter(doc => doc.kind === 'invoice' && doc.issuedAt && !doc.supersededBy)
    .map(doc => ({ doc, ...balances(doc, state) }))
    .filter(invoice => invoice.remaining > 0)
    .sort((a, b) => (a.doc.due || '9999').localeCompare(b.doc.due || '9999') || b.doc.date.localeCompare(a.doc.date))
}

export function isOverdue(doc: Doc) {
  return Boolean(doc.due && doc.due < today())
}

export function paymentDocument(state: State, entry: Entry) {
  return activeInvoice(state, entry.ledger) ??
    state.docs.find(doc => doc.ledger === entry.ledger && doc.issuedAt && !doc.supersededBy &&
      (doc.kind === 'estimate' || doc.kind === 'note'))
}

export function nextDocument(state: State, source: Doc, kind: 'invoice' | 'balance' | 'receipt') {
  if (kind === 'invoice') {
    return activeInvoice(state, source.ledger) ??
      state.docs.find(item => item.kind === 'invoice' && item.ledger === source.ledger &&
        !item.issuedAt && item.source === source.id && !item.revises)
  }
  const amounts = balances(source, state)
  const related = state.docs.filter(item => item.kind === kind && item.ledger === source.ledger && !item.supersededBy)
  return related.find(item => !item.issuedAt && item.source === source.id && !item.revises) ??
    related.find(item => sameSettlement(item.snapshot, amounts))
}
