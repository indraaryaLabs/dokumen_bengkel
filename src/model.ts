import { BUSINESS_NAME } from './branding.ts'
import { currentTemplateVersion, defaultDocumentTemplate, normalizeTemplate, type DocumentTemplate } from './document-templates.ts'
import { isWorkshopPng } from './workshop-artwork.ts'

export const documentKinds = {
  estimate: { label: 'Estimasi Harga', short: 'Estimasi', prefix: 'EST', description: 'Penawaran sebelum pekerjaan dimulai.' },
  invoice: { label: 'Invoice', short: 'Invoice', prefix: 'INV', description: 'Tagihan jasa atau barang untuk pelanggan.' },
  note: { label: 'Nota', short: 'Nota', prefix: 'NTA', description: 'Bukti transaksi yang langsung lunas.' },
  balance: { label: 'Tagihan Sisa', short: 'Tagihan sisa', prefix: 'TAG', description: 'Tagih saldo yang belum dibayar.' },
  receipt: { label: 'Bukti Pelunasan', short: 'Pelunasan', prefix: 'LNS', description: 'Bukti setelah seluruh pembayaran diterima.' },
} as const

export type Kind = keyof typeof documentKinds
export type Method = 'Transfer' | 'Tunai' | 'QRIS' | 'Lainnya'
export const paymentMethods: Method[] = ['Transfer', 'Tunai', 'QRIS', 'Lainnya']
export const units = ['pcs', 'set', 'unit', 'meter', 'kg', 'jam', 'paket', 'lembar', 'batang']
export const MAX_MONEY = 999_999_999_999

export type MarkKind = 'signature' | 'stamp'
export type WorkshopMark = { id: string; kind: MarkKind; name: string; data: string }
export type Profile = {
  name: string; phone: string; address: string; bank: string; account: string; accountName: string
  logo: string
  marks?: WorkshopMark[]
}
export type ProfileChanges = Partial<Omit<Profile, 'name' | 'marks'>>
export type Customer = { name: string; phone: string; address: string }
export type Line = { id: string; label: string; detail: string; qty: string; unit: string; price: number }
export type Signoff = { issuer: string; recipient: string; counterparty: boolean; meterai: boolean; signatureId?: string; stampId?: string }
export const defaultSignoff: Signoff = { issuer: '', recipient: '', counterparty: false, meterai: false }
export type Entry = { id: string; ledger: string; amount: number; method: Method; date: string; note: string; reverses: string }
export type Snapshot = { profile: Profile; total: number; paid: number; remaining: number; history: Entry[]; reference: string; templateVersion?: number; template?: DocumentTemplate }
export type Doc = {
  id: string; kind: Kind; ledger: string; source: string; revises: string; supersededBy: string; version: number
  template?: DocumentTemplate; title: string; customer: Customer; lines: Line[]; date: string; due: string; lead: string; description: string
  quote: boolean; method: Method; reference: string; externalTotal: number; externalPaid: number
  paidOnIssue?: boolean; paymentDate?: string; signoff?: Signoff
  number: string; issuedAt: string; updatedAt: string; snapshot: Snapshot | null; archivedAt?: string
}
export type State = { revision: number; profile: Profile; docs: Doc[]; entries: Entry[]; serials: Record<string, number> }
export type Action =
  | { type: 'save'; doc: Doc; expected: number }
  | { type: 'issue'; doc: Doc; expected: number }
  | { type: 'discard' | 'delete' | 'remove-example' | 'attach-bank'; id: string; expected: number }
  | { type: 'archive' | 'restore'; id: string; expected: number }
  | { type: 'payment'; docId: string; amount: number; method: Method; date: string; note: string }
  | { type: 'reverse'; entryId: string; reason: string }
  | { type: 'profile'; profile: Profile }
  | { type: 'profile'; changes: ProfileChanges }
  | { type: 'workshop-mark'; kind: MarkKind; name: string; data: string }

export class RuleError extends Error {}

export const defaultProfile: Profile = { name: BUSINESS_NAME, address: '', phone: '', bank: '', account: '', accountName: '', logo: '' }

export function today(now = Date.now()) {
  return new Date(now + 8 * 60 * 60 * 1000).toISOString().slice(0, 10)
}

export function newLine(): Line {
  return { id: crypto.randomUUID(), label: '', detail: '', qty: '1', unit: 'pcs', price: 0 }
}

export function newDocument(kind: Kind): Doc {
  const id = crypto.randomUUID()
  return {
    id, kind, ledger: id, source: '', revises: '', supersededBy: '', version: 0, template: defaultDocumentTemplate, title: '',
    customer: { name: '', phone: '', address: '' }, lines: ['estimate', 'invoice', 'note'].includes(kind) ? [newLine()] : [],
    date: today(), due: '', lead: '', description: '', quote: false, method: 'Transfer', reference: '',
    paidOnIssue: kind === 'invoice', paymentDate: today(),
    signoff: { ...defaultSignoff },
    externalTotal: 0, externalPaid: 0, number: '', issuedAt: '', updatedAt: '', snapshot: null,
  }
}

export function createFrom(source: Doc, kind: Kind, revise = false): Doc {
  const doc = newDocument(kind)
  return {
    ...doc, template: normalizeTemplate(source.snapshot?.template ?? source.template, 'standar'), title: source.title, customer: { ...source.customer }, description: source.description,
    lines: ['invoice', 'estimate', 'note'].includes(kind) ? source.lines.map(line => ({ ...line, id: crypto.randomUUID() })) : [],
    quote: revise && source.quote, due: revise && kind !== 'estimate' ? source.due : '', lead: source.lead, method: source.method,
    ledger: source.ledger, source: revise ? source.source : source.id, revises: revise ? source.id : '',
    reference: revise ? source.reference : '', externalTotal: revise ? source.externalTotal : 0, externalPaid: revise ? source.externalPaid : 0,
    paidOnIssue: kind === 'invoice' && !revise, signoff: source.signoff ? { ...source.signoff } : undefined,
  }
}

export function duplicate(source: Doc): Doc {
  const doc = createFrom(source, source.kind)
  return { ...doc, ledger: doc.id, source: '', reference: source.reference, externalTotal: source.externalTotal,
    externalPaid: source.externalPaid, quote: source.quote, due: '', revises: '' }
}

export function lineTotal(line: Line) {
  const qty = Number(line.qty.replace(',', '.'))
  if (!Number.isFinite(qty) || qty <= 0 || qty > 100_000 || !Number.isSafeInteger(line.price || 0) || line.price < 0 || line.price > MAX_MONEY) return 0
  const scaled = BigInt(Math.round(qty * 1000))
  return Number((scaled * BigInt(line.price) + 500n) / 1000n)
}

export const docTotal = (doc: Doc) => doc.lines.reduce((sum, line) => sum + lineTotal(line), 0)
export const flowDocs = (state: State, ledger: string) => state.docs.filter(doc => doc.ledger === ledger && doc.issuedAt && !doc.supersededBy)
export const activeInvoice = (state: State, ledger: string) => flowDocs(state, ledger).find(doc => doc.kind === 'invoice')
export const ledgerEntries = (state: State, ledger: string) => state.entries.filter(entry => entry.ledger === ledger)
export const entrySum = (history: Entry[]) => history.reduce((sum, entry) => sum + entry.amount, 0)
export const currentPaid = (state: State, ledger: string) => entrySum(ledgerEntries(state, ledger))
const currency = new Intl.NumberFormat('id-ID')

export function rupiah(value: number) { return 'Rp' + currency.format(value || 0) }
export function formatDate(value: string) {
  if (!value) return '—'
  return new Intl.DateTimeFormat('id-ID', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Makassar' }).format(new Date(value.slice(0, 10) + 'T12:00:00Z'))
}

export function balances(doc: Doc, state: State, frozen = false): Snapshot {
  if (frozen && doc.snapshot) return doc.snapshot
  const source = state.docs.find(item => item.id === doc.source)
  const history = ledgerEntries(state, doc.ledger)
  let total = docTotal(doc)
  let paid = entrySum(history)
  if (doc.kind === 'balance' || doc.kind === 'receipt') {
    total = source ? docTotal(activeInvoice(state, source.ledger) ?? source) : doc.externalTotal
    paid = source ? paid : doc.externalPaid
  } else if (!doc.issuedAt && (doc.kind === 'note' || doc.kind === 'invoice' && doc.paidOnIssue)) {
    paid = total
  }
  const { marks: _workspaceMarks, ...issuer } = state.profile
  return { total, paid, remaining: Math.max(0, total - paid), history, profile: { ...issuer, name: BUSINESS_NAME }, reference: source?.number || doc.reference }
}

export function documentBank(doc: Doc, { profile, remaining }: Snapshot) {
  if (!profile.account) return null
  const payable = (doc.kind === 'invoice' || doc.kind === 'balance') && remaining > 0
  return {
    title: payable ? 'Rekening pembayaran' : 'Rekening bengkel',
    account: [profile.bank, profile.account].filter(Boolean).join(' · '),
    holder: profile.accountName,
  }
}

export function sameSettlement(previous: Snapshot | null, current: Snapshot) {
  if (!previous || previous.total !== current.total || previous.paid !== current.paid ||
    previous.history.length !== current.history.length) return false
  const entries = new Set(current.history.map(entry => entry.id))
  return previous.history.every(entry => entries.has(entry.id))
}

export function paperTemplate(doc: Doc) {
  if (doc.snapshot) return doc.snapshot.templateVersion && doc.snapshot.templateVersion >= 3
    ? normalizeTemplate(doc.snapshot.template, 'standar')
    : null
  return normalizeTemplate(doc.template)
}

export function paperTitle(doc: Doc) {
  return doc.kind === 'estimate' && doc.quote ? 'Penawaran Harga' : documentKinds[doc.kind].label
}

export function statusFor(doc: Doc, state: State) {
  if (!doc.issuedAt) return 'Draf'
  if (doc.supersededBy) return 'Direvisi'
  if (doc.kind === 'estimate') return 'Terbit'
  if (doc.kind === 'note') return currentPaid(state, doc.ledger) === docTotal(doc) ? 'Lunas' : 'Dikoreksi'
  if (doc.kind === 'receipt') {
    return doc.source && balances(doc, state).remaining > 0 ? 'Dikoreksi' : 'Lunas'
  }
  const { remaining, paid } = balances(doc, state)
  if (!remaining) return 'Lunas'
  if (doc.due && doc.due < today()) return 'Lewat tempo'
  return paid > 0 ? 'Sebagian dibayar' : 'Belum lunas'
}

export function normalizedPhone(value: string) {
  const digits = value.replace(/\D/g, '')
  if (digits.startsWith('0')) return '62' + digits.slice(1)
  if (digits.startsWith('8')) return '62' + digits
  return digits
}

function must(value: unknown, message: string): asserts value {
  if (!value) throw new RuleError(message)
}
function trim(input: unknown, max: number) { return typeof input === 'string' ? input.trim().slice(0, max) : '' }
function validId(value: unknown): value is string { return typeof value === 'string' && /^[0-9a-f-]{36}$/i.test(value) }
function money(value: unknown): value is number { return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= MAX_MONEY }
function validDate(input: unknown): input is string {
  if (typeof input !== 'string' || !/^20\d\d-\d\d-\d\d$/.test(input)) return false
  const date = new Date(input + 'T00:00:00Z')
  return !Number.isNaN(date.valueOf()) && date.toISOString().startsWith(input)
}
function validatedMethod(input: unknown): Method {
  must(paymentMethods.includes(input as Method), 'Pilih metode pembayaran.')
  return input as Method
}
function getDoc(state: State, id: string) { return state.docs.find(item => item.id === id) }

export function workshopMark(profile: Profile, kind: MarkKind, id?: string) {
  return id ? profile.marks?.find(mark => mark.id === id && mark.kind === kind) : undefined
}

function selectedMark(profile: Profile, kind: MarkKind, id?: string) {
  if (!id) return undefined
  must(validId(id) && workshopMark(profile, kind, id), 'Gambar pengesahan tidak tersedia. Pilih ulang gambar pada draf.')
  return id
}

function cleanDoc(state: State, input: Doc, old: Doc | undefined, stamp: string): Doc {
  must(input && validId(input.id) && Object.hasOwn(documentKinds, input.kind), 'Jenis dokumen tidak valid.')
  const kind = old?.kind ?? input.kind
  const source = trim(input.source, 36)
  const revises = old?.revises ?? trim(input.revises, 36)
  const sourceDoc = source ? getDoc(state, source) : undefined
  const previous = revises ? getDoc(state, revises) : undefined
  if (revises) {
    must(previous?.issuedAt && previous.kind === kind && !previous.supersededBy, 'Versi dokumen sudah berubah. Buka versi terbaru.')
    must(kind !== 'note', 'Gunakan duplikasi untuk membuat nota baru.')
  }
  if (source && !revises) {
    must(sourceDoc?.issuedAt && !sourceDoc.supersededBy, 'Pilih dokumen sumber yang masih berlaku.')
    must((kind === 'invoice' && sourceDoc.kind === 'estimate') ||
      (['balance', 'receipt'].includes(kind) && sourceDoc.kind === 'invoice'), 'Dokumen sumber tidak sesuai.')
  }
  const ledger = previous?.ledger ?? sourceDoc?.ledger ?? input.id
  const lines: Line[] = Array.isArray(input.lines) ? input.lines.slice(0, 100).map(line => ({
    id: validId(line?.id) ? line.id : crypto.randomUUID(),
    label: trim(line?.label, 200), detail: trim(line?.detail, 800), qty: trim(line?.qty, 12), unit: trim(line?.unit, 24) || 'pcs',
    price: money(line?.price) ? line.price : 0,
  })) : []
  return {
    id: input.id, kind, ledger, source, revises, supersededBy: '', version: (old?.version ?? 0) + 1,
    template: normalizeTemplate(input.template ?? old?.template), title: trim(input.title, 200), customer: {
      name: trim(input.customer?.name, 150), phone: trim(input.customer?.phone, 35), address: trim(input.customer?.address, 400),
    }, lines, date: validDate(input.date) ? input.date : today(), due: kind !== 'estimate' && validDate(input.due) ? input.due : '',
    lead: trim(input.lead, 120), description: trim(input.description, 1200), quote: input.quote === true,
    method: paymentMethods.includes(input.method) ? input.method : 'Transfer',
    paidOnIssue: kind === 'invoice' && input.paidOnIssue === true,
    paymentDate: validDate(input.paymentDate) ? input.paymentDate : undefined,
    signoff: input.signoff && typeof input.signoff === 'object' ? {
      issuer: trim(input.signoff.issuer, 100), recipient: trim(input.signoff.recipient, 100),
      counterparty: input.signoff.counterparty === true, meterai: input.signoff.meterai === true,
      signatureId: selectedMark(state.profile, 'signature', input.signoff.signatureId),
      stampId: selectedMark(state.profile, 'stamp', input.signoff.stampId),
    } : undefined,
    reference: trim(input.reference, 100), externalTotal: money(input.externalTotal) ? input.externalTotal : 0,
    externalPaid: money(input.externalPaid) ? input.externalPaid : 0, number: '', issuedAt: '', updatedAt: stamp, snapshot: null,
  }
}

export function validateIssue(doc: Doc, state: State) {
  must(doc.title.trim() && doc.customer.name.trim(), 'Isi judul pekerjaan dan nama pelanggan.')
  must(doc.kind === 'estimate' || !doc.due || doc.due >= doc.date, 'Jatuh tempo harus pada atau setelah tanggal dokumen.')
  if (doc.kind === 'note' || doc.kind === 'invoice' && doc.paidOnIssue) {
    const date = doc.paymentDate || doc.date
    must(validDate(date) && date <= today(), 'Masukkan tanggal pembayaran yang sudah diterima.')
  }
  if (doc.kind === 'estimate' || doc.kind === 'invoice' || doc.kind === 'note') {
    must(doc.lines.length && doc.lines.every(line => line.label.trim() && /^\d{1,6}([.,]\d{1,3})?$/.test(line.qty) &&
      Number(line.qty.replace(',', '.')) > 0 && Number(line.qty.replace(',', '.')) <= 100_000), 'Isi nama dan jumlah yang valid pada setiap item.')
    const total = docTotal(doc)
    must(total > 0 && total <= MAX_MONEY, 'Total pekerjaan harus lebih dari Rp0 dan masih dalam rentang nominal.')
    must(total >= currentPaid(state, doc.ledger), 'Total dokumen lebih kecil dari pembayaran yang tercatat.')
    if (doc.kind === 'invoice') {
      const existing = activeInvoice(state, doc.ledger)
      must(!existing || existing.id === doc.revises, 'Transaksi ini sudah memiliki invoice aktif.')
    }
  } else {
    if (!doc.source) must(doc.reference, 'Isi nomor atau referensi transaksi lama.')
    const amounts = balances(doc, state)
    const { total, paid, remaining } = amounts
    must(total > 0 && paid <= total, 'Periksa total transaksi dan jumlah pembayaran.')
    must(doc.kind === 'receipt' ? remaining === 0 : remaining > 0 && paid > 0,
      doc.kind === 'receipt' ? 'Bukti pelunasan dapat diterbitkan setelah saldo Rp0.' : 'Tagihan sisa memerlukan DP tercatat dan saldo yang belum lunas.')
    if (doc.source && !doc.revises) {
      const published = flowDocs(state, doc.ledger).find(item => item.kind === doc.kind && sameSettlement(item.snapshot, amounts))
      must(!published, 'Dokumen untuk saldo ini sudah terbit. Buka kembali dari dokumen terkait pada invoice.')
    }
  }
}

export function removableExample(doc: Doc, state: State) {
  const item = doc.lines[0]
  if (doc.kind !== 'invoice' || !/^INV-20\d{2}-0001$/.test(doc.number) ||
      doc.description !== 'Data contoh portofolio.' || doc.title !== 'Fabrikasi dudukan pompa' ||
      doc.customer.name !== 'PT Contoh Teknik' || doc.ledger !== doc.id ||
      doc.source || doc.revises || doc.supersededBy || !doc.issuedAt || doc.lines.length !== 1 ||
      item.label !== 'Dudukan baja 8 mm' || item.detail !== 'Potong, las, dan periksa kelurusan.' ||
      item.qty !== '2' || item.unit !== 'set' || item.price !== 425_000 ||
      doc.snapshot?.total !== 850_000 || doc.snapshot.paid !== 0 ||
      state.docs.some(other => other.id !== doc.id && (other.ledger === doc.ledger || other.source === doc.id || other.revises === doc.id))) return null
  const entries = ledgerEntries(state, doc.ledger)
  const payment = entries[0]
  return entries.length === 1 && payment.note === 'Contoh uang muka' && payment.date === doc.date &&
    payment.method === 'Transfer' && payment.amount === 300_000 && !payment.reverses ? payment : null
}

export function canRemoveIssued(doc: Doc, state: State) {
  return Boolean(doc.issuedAt && doc.archivedAt) && !state.entries.some(entry => entry.ledger === doc.ledger)
    && !state.docs.some(item => item.id !== doc.id && (item.ledger === doc.ledger || item.source === doc.id || item.revises === doc.id))
}

export function apply(state: State, action: Action, operation: string, stamp = new Date().toISOString()): State {
  must(action && typeof action.type === 'string' && validId(operation), 'Permintaan tidak valid.')
  const next: State = { ...state, docs: [...state.docs], entries: [...state.entries], serials: { ...state.serials }, revision: state.revision + 1 }
  if (action.type === 'profile') {
    const p = 'changes' in action ? { ...state.profile, ...action.changes } : action.profile
    must(p && trim(p.name, 100), 'Nama bengkel wajib diisi.')
    const logo = trim(p.logo, 121_000)
    must(!logo || /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(logo) && logo.length <= 120_000, 'Gunakan logo PNG atau JPEG hingga 90 KB.')
    next.profile = {
      name: trim(p.name, 100), address: trim(p.address, 400), phone: trim(p.phone, 35),
      bank: trim(p.bank, 100), account: trim(p.account, 50), accountName: trim(p.accountName, 100), logo, marks: state.profile.marks,
    }
  } else if (action.type === 'workshop-mark') {
    const { kind, data } = action
    must(kind === 'signature' || kind === 'stamp', 'Jenis gambar pengesahan tidak valid.')
    must(isWorkshopPng(data), 'Gambar pengesahan tidak valid atau melebihi ukuran yang didukung.')
    const marks = state.profile.marks ?? []
    if (!marks.some(mark => mark.kind === kind && mark.data === data)) {
      const name = trim(action.name, 80) || (kind === 'signature' ? 'Tanda tangan' : 'Stempel bengkel')
      next.profile = { ...state.profile, marks: [...marks, { id: operation, kind, name, data }] }
    }
  } else if (action.type === 'save' || action.type === 'issue') {
    const existing = getDoc(state, action.doc?.id)
    must(!existing?.issuedAt, 'Dokumen terbit dikunci. Buat revisi untuk mengubahnya.')
    must((existing?.version ?? 0) === action.expected, 'Draf telah berubah di perangkat lain. Muat ulang sebelum melanjutkan.')
    const doc = cleanDoc(state, action.doc, existing, stamp)
    if (action.type === 'issue') {
      validateIssue(doc, state)
      const key = doc.kind + '-' + doc.date.slice(0, 4)
      const sequence = (state.serials[key] ?? 0) + 1
      next.serials[key] = sequence
      doc.number = documentKinds[doc.kind].prefix + '-' + doc.date.slice(0, 4) + '-' + String(sequence).padStart(4, '0')
      doc.issuedAt = stamp
      if (doc.kind === 'note' || doc.kind === 'invoice' && doc.paidOnIssue) {
        const amount = docTotal(doc) - currentPaid(state, doc.ledger)
        if (amount > 0) next.entries.push({ id: operation, ledger: doc.ledger, amount, date: doc.paymentDate || doc.date,
          method: doc.method, note: doc.kind === 'note' ? 'Pembayaran nota' : 'Dilunasi saat penerbitan', reverses: '' })
      }
      doc.snapshot = { ...balances(doc, next), templateVersion: currentTemplateVersion, template: doc.template }
      if (doc.revises) next.docs = next.docs.map(item => item.id === doc.revises ? { ...item, supersededBy: doc.id } : item)
    }
    next.docs = [doc, ...next.docs.filter(item => item.id !== doc.id)]
  } else if (action.type === 'discard') {
    const doc = getDoc(state, action.id)
    must(doc && !doc.issuedAt && doc.version === action.expected, 'Draf telah berubah atau sudah diterbitkan.')
    next.docs = next.docs.filter(item => item.id !== doc.id)
  } else if (action.type === 'attach-bank') {
    const doc = getDoc(state, action.id)
    must(doc?.issuedAt && doc.snapshot && doc.version === action.expected, 'Dokumen telah berubah. Muat ulang sebelum melanjutkan.')
    must(!doc.snapshot.profile.account, 'Dokumen sudah memuat rekening. Buat revisi untuk menggantinya.')
    const { bank, account, accountName } = state.profile
    must(account, 'Simpan nomor rekening di Pengaturan terlebih dahulu.')
    const snapshot = { ...doc.snapshot, profile: { ...doc.snapshot.profile, bank, account, accountName } }
    next.docs = next.docs.map(item => item.id === doc.id ? { ...doc, snapshot, version: doc.version + 1, updatedAt: stamp } : item)
  } else if (action.type === 'remove-example') {
    const doc = getDoc(state, action.id)
    must(doc && doc.version === action.expected, 'Dokumen telah berubah. Muat ulang sebelum melanjutkan.')
    const payment = removableExample(doc, state)
    must(payment, 'Dokumen contoh sudah memiliki perubahan transaksi. Gunakan opsi arsip.')
    next.entries = next.entries.filter(entry => entry.id !== payment.id)
    next.docs = next.docs.filter(item => item.id !== doc.id)
  } else if (action.type === 'delete') {
    const doc = getDoc(state, action.id)
    must(doc && doc.version === action.expected, 'Dokumen telah berubah. Muat ulang sebelum melanjutkan.')
    must(canRemoveIssued(doc, state), 'Arsipkan dokumen terlebih dahulu. Dokumen dengan pembayaran atau dokumen terkait disimpan di arsip.')
    next.docs = next.docs.filter(item => item.id !== doc.id)
  } else if (action.type === 'archive' || action.type === 'restore') {
    const doc = getDoc(state, action.id)
    must(doc?.issuedAt && doc.version === action.expected, 'Dokumen telah berubah. Muat ulang sebelum melanjutkan.')
    must(Boolean(doc.archivedAt) === (action.type === 'restore'), 'Status arsip dokumen sudah berubah.')
    const updated = { ...doc, archivedAt: action.type === 'archive' ? stamp : undefined, updatedAt: stamp, version: doc.version + 1 }
    next.docs = next.docs.map(item => item.id === doc.id ? updated : item)
  } else if (action.type === 'payment') {
    const doc = getDoc(state, action.docId)
    must(doc?.issuedAt && !doc.supersededBy && (doc.kind === 'invoice' || doc.kind === 'estimate'), 'Pilih invoice atau estimasi aktif.')
    const invoice = activeInvoice(state, doc.ledger)
    const { remaining } = balances(invoice ?? doc, state)
    must(money(action.amount) && action.amount > 0 && action.amount <= remaining, 'Nominal pembayaran harus lebih dari Rp0 dan tidak boleh melebihi saldo.')
    must(validDate(action.date) && action.date <= today(), 'Masukkan tanggal pembayaran yang sudah diterima.')
    next.entries.push({ id: operation, ledger: doc.ledger, amount: action.amount, method: validatedMethod(action.method),
      date: action.date, note: trim(action.note, 400), reverses: '' })
  } else if (action.type === 'reverse') {
    const entry = state.entries.find(item => item.id === action.entryId)
    must(entry && entry.amount > 0 && !state.entries.some(item => item.reverses === entry.id), 'Pembayaran ini sudah dikoreksi atau tidak ditemukan.')
    const note = trim(action.reason, 400)
    must(note, 'Isi alasan koreksi pembayaran.')
    next.entries.push({ ...entry, id: operation, amount: -entry.amount, date: today(), note, reverses: entry.id })
  } else {
    throw new RuleError('Aksi tidak dikenal.')
  }
  return next
}

export function cleanState(): State {
  return { revision: 0, profile: { ...defaultProfile }, docs: [], entries: [], serials: {} }
}
