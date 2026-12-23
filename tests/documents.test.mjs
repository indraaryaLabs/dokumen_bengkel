import assert from 'node:assert/strict'
import test from 'node:test'
import { decodePDFRawStream, PDFDocument, PDFName, StandardFonts } from 'pdf-lib'
import { unzipSync, strFromU8 } from 'fflate'
import { apply, balances, cleanState, createFrom, defaultProfile, docTotal, newDocument, newLine, paperTemplate, statusFor, today } from '../src/model.ts'
import { currentTemplateVersion, documentTemplates, printEditions, templateChoices } from '../src/document-templates.ts'
import { sessionIdleMs } from '../shared/session-policy.ts'
import { BUSINESS_NAME } from '../src/branding.ts'
import { documentFile } from '../src/pdf.ts'
import { archiveCsv } from '../src/archive-csv.ts'
import { archiveXlsx } from '../src/archive-xlsx.ts'
import { wrapPdfText } from '../src/pdf-text.ts'
import { filterArchive, invoiceQueue, nextDocument } from '../src/ledger.ts'
import { localDatabase } from '../scripts/local-database.mjs'
import worker from '../dist/server/index.js'

const id = () => crypto.randomUUID()
const initial = { ...cleanState(), profile: { ...defaultProfile, name: 'Bengkel Contoh' } }
const sample = (kind, price = 12_500_000) => {
  const doc = newDocument(kind)
  if (kind === 'invoice') doc.paidOnIssue = false
  doc.title = 'Fabrikasi kopling bor'
  doc.customer.name = 'PT Contoh'
  if (doc.lines.length) Object.assign(doc.lines[0], { label: 'Bubut badan kopling', price })
  return doc
}
const issue = (state, doc, operation = id()) => apply(state, { type: 'issue', doc, expected: doc.version }, operation)
const payment = (doc, amount) => ({ type: 'payment', docId: doc.id, amount, method: 'Transfer', date: today(), note: '' })

test('DP dari estimasi dibawa ke satu invoice dan dokumen sisa dibekukan saat diterbitkan', () => {
  const estimate = sample('estimate')
  let state = issue(initial, estimate)
  state = apply(state, payment(estimate, 5_000_000), id())
  const issuedEstimate = state.docs[0]
  const invoiceDraft = createFrom(issuedEstimate, 'invoice')
  invoiceDraft.paidOnIssue = false
  state = issue(state, invoiceDraft)
  const invoice = state.docs[0]
  assert.equal(balances(invoice, state).remaining, 7_500_000)
  assert.throws(() => issue(state, createFrom(issuedEstimate, 'invoice')), /invoice aktif/)
  state = issue(state, createFrom(invoice, 'balance'))
  const balance = state.docs[0]
  assert.equal(balance.snapshot.remaining, 7_500_000)
  assert.equal(nextDocument(state, invoice, 'balance')?.id, balance.id)
  assert.equal(invoiceQueue(state).length, 1)
  assert.equal(filterArchive(state, 'kopling PT', 'Perlu ditagih', '').length, 1)
  assert.throws(() => issue(state, createFrom(invoice, 'balance')), /sudah terbit/)
  assert.throws(() => issue(state, createFrom(invoice, 'receipt')), /saldo Rp0/)
  assert.throws(() => apply(state, payment(invoice, 7_500_001), id()), /melebihi saldo/)
  const operation = id()
  state = apply(state, payment(invoice, 7_500_000), operation)
  state = issue(state, createFrom(invoice, 'receipt'))
  const receipt = state.docs[0]
  assert.equal(receipt.snapshot.paid, 12_500_000)
  assert.equal(receipt.snapshot.history.length, 2)
  assert.equal(receipt.snapshot.templateVersion, currentTemplateVersion)
  assert.equal(invoiceQueue(state).length, 0)
  assert.equal(nextDocument(state, invoice, 'receipt')?.id, receipt.id)
  assert.throws(() => issue(state, createFrom(invoice, 'receipt')), /sudah terbit/)
  assert.equal(balances(balance, state, true).remaining, 7_500_000)
  assert.equal(statusFor(balance, state), 'Lunas')
  state = apply(state, { type: 'reverse', entryId: operation, reason: 'Pembayaran tercatat dua kali' }, id())
  assert.equal(statusFor(receipt, state), 'Dikoreksi')
  assert.equal(balances(invoice, state).remaining, 7_500_000)
  assert.throws(() => apply(state, { type: 'reverse', entryId: operation, reason: 'Ulang' }, id()), /sudah dikoreksi/)
})

test('nota mencatat pembayaran tunggal dan dokumen terbit tidak dapat ditimpa', () => {
  const doc = sample('note', 899_000)
  doc.lines[0].qty = '1,5'
  assert.equal(docTotal(doc), 1_348_500)
  const state = issue(initial, doc)
  assert.equal(state.entries.length, 1)
  assert.equal(state.docs[0].snapshot.remaining, 0)
  assert.equal(state.entries[0].amount, 1_348_500)
  assert.throws(() => apply(state, { type: 'save', doc, expected: 0 }, id()), /dikunci/)
})

test('invoice lunas mencatat sisa setelah DP dan revisi tidak menduplikasi pembayaran', () => {
  const estimate = sample('estimate', 2_000_000)
  let state = issue(initial, estimate)
  state = apply(state, payment(estimate, 350_000), id())
  const draft = { ...createFrom(state.docs[0], 'invoice'), method: 'Tunai', paymentDate: today() }
  assert.equal(draft.paidOnIssue, true)
  assert.equal(balances(draft, state).remaining, 0)
  state = issue(state, draft)
  const invoice = state.docs[0]
  assert.equal(invoice.snapshot.remaining, 0)
  assert.equal(invoice.snapshot.paid, 2_000_000)
  assert.equal(state.entries.at(-1).amount, 1_650_000)
  assert.equal(state.entries.at(-1).method, 'Tunai')
  state = issue(state, { ...createFrom(invoice, 'invoice', true), paidOnIssue: true })
  assert.equal(state.entries.length, 2)
  assert.equal(invoiceQueue(state).length, 0)
})

test('CSV koma dan titik koma mempertahankan tanda kutip, aksen, baris, dan nominal', () => {
  const doc = sample('invoice', 25_000)
  doc.customer.name = '=1+2'
  doc.title = 'Pompa Ø; model "A"\nPengecekan'
  const state = issue(initial, doc)
  for (const delimiter of [',', ';']) {
    const csv = archiveCsv(state, delimiter)
    assert.ok(csv.startsWith('\uFEFF"Nomor"' + delimiter + '"Jenis dokumen"'))
    assert.ok(csv.includes(delimiter + `"'=1+2"` + delimiter + '"Pompa Ø; model ""A""\r\nPengecekan"'))
    assert.ok(csv.endsWith([25_000, 0, 25_000].join(delimiter) + '\r\n'))
  }
  assert.equal(archiveCsv(state), archiveCsv(state, ','))
})

test('arsip Excel memiliki ringkasan, filter, tanggal dan nominal numerik, serta format cetak', () => {
  const doc = sample('invoice', 25_000)
  doc.customer.name = '=1+1'
  const workbook = unzipSync(new Uint8Array(archiveXlsx(issue(initial, doc))))
  const sheet = strFromU8(workbook['xl/worksheets/sheet1.xml'])
  const table = strFromU8(workbook['xl/tables/table1.xml'])
  assert.match(table, /<autoFilter ref="A7:I8"\/>/)
  assert.match(sheet, /<pane ySplit="7"/)
  assert.match(sheet, /<c r="C8" s="8"><v>\d+<\/v>/)
  assert.match(sheet, /<c r="D8" s="7" t="inlineStr"><is><t xml:space="preserve">=1\+1/)
  assert.match(sheet, /<c r="G8" s="9"><v>25000<\/v>/)
  assert.match(sheet, /Dokumen terbit/)
  assert.match(sheet, /orientation="landscape"/)
  assert.match(strFromU8(workbook['xl/styles.xml']), /Rp/)
})

test('Surat Resmi adalah default, pengesahan dipilih per dokumen, dan PDF mengarsipkan gambar lama', async () => {
  const image = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR1sAAAAASUVORK5CYII='
  const draft = sample('estimate')
  assert.equal(draft.template, 'formal')
  draft.due = '2020-01-01'
  const signatureId = id(), stampId = id()
  let state = apply(initial, { type: 'workshop-mark', kind: 'signature', name: 'Paraf bengkel', data: image }, signatureId)
  state = apply(state, { type: 'workshop-mark', kind: 'stamp', name: 'Cap bengkel', data: image }, stampId)
  assert.throws(() => issue(state, { ...draft, signoff: { ...draft.signoff, signatureId: stampId } }), /tidak tersedia/)
  assert.throws(() => apply(state, { type: 'workshop-mark', kind: 'stamp', name: 'Salah', data: 'data:image/png;base64,abcd' }, id()), /tidak valid/)
  draft.signoff = { ...draft.signoff, signatureId, stampId, meterai: true }
  state = issue(state, draft)
  const published = state.docs[0]
  assert.equal(published.due, '')
  assert.equal(published.snapshot.profile.marks, undefined)
  state = apply(state, { type: 'profile', profile: { ...defaultProfile, address: 'Alamat yang diperbarui' } }, id())
  assert.equal(state.profile.marks.length, 2)
  const pdf = await PDFDocument.load(await (await documentFile(published, state)).arrayBuffer())
  assert.equal(pdf.getPage(0).node.Resources().lookup(PDFName.of('XObject')).entries().length, 2)
  const plain = Buffer.from(decodePDFRawStream(pdf.context.lookup(pdf.getPage(0).node.Contents().get(0))).decode()).toString('ascii')
  const contains = value => plain.includes(Buffer.from(value).toString('hex').toUpperCase())
  assert.equal(contains('Ruang meterai'), true)
  assert.equal(contains('Berlaku sampai'), false)
  assert.equal(contains('Tanggal: __________________'), false)
})

test('dokumen manual dan versi invoice lama mempertahankan snapshot', () => {
  const balance = { ...sample('balance'), reference: 'Nota kertas 34', externalTotal: 1_000_000, externalPaid: 250_000 }
  let state = issue(initial, balance)
  assert.equal(state.docs[0].snapshot.reference, 'Nota kertas 34')
  assert.equal(state.docs[0].snapshot.remaining, 750_000)
  assert.equal(state.entries.length, 0)
  const receipt = { ...sample('receipt'), externalTotal: 123, externalPaid: 123, reference: 'Nota kertas 88' }
  state = issue(state, receipt)
  assert.equal(state.docs[0].snapshot.remaining, 0)
  const draft = sample('invoice')
  state = issue(state, draft)
  const issued = state.docs[0]
  const revision = createFrom(issued, 'invoice', true)
  revision.lines[0].price = 13_000_000
  state = issue(state, revision)
  assert.equal(state.docs.find(doc => doc.id === issued.id).snapshot.total, 12_500_000)
  assert.equal(state.docs.find(doc => doc.id === issued.id).supersededBy, revision.id)
})

test('nama penerbit baru berlaku untuk draf dan PDF dengan profil lama', async () => {
  const draft = sample('invoice')
  const previous = { ...draft, snapshot: { ...balances(draft, initial), profile: initial.profile } }
  assert.equal(balances(previous, initial, true).profile.name, initial.profile.name)
  assert.equal(balances(draft, initial, true).profile.name, BUSINESS_NAME)
  const state = issue({ ...initial, profile: { ...initial.profile, name: '' } }, draft)
  const published = state.docs[0]
  assert.equal(published.snapshot.profile.name, BUSINESS_NAME)
  const pdf = await documentFile(published, state)
  const parsed = await PDFDocument.load(await pdf.arrayBuffer())
  assert.equal(parsed.getAuthor(), BUSINESS_NAME)
})

test('template tersimpan pada draf, diterbitkan ke PDF A4, dan dibekukan di arsip', async () => {
  for (const template of templateChoices) {
    const draft = { ...sample('invoice'), template }
    const saved = apply(initial, { type: 'save', doc: draft, expected: 0 }, id())
    assert.equal(saved.docs[0].template, template)
    const issued = issue(saved, saved.docs[0])
    const invoice = issued.docs[0]
    assert.equal(invoice.snapshot.template, template)
    assert.equal(paperTemplate({ ...invoice, template: 'invalid' }), template)
    assert.equal(createFrom(invoice, 'invoice', true).template, template)
    const pdf = await PDFDocument.load(await (await documentFile(invoice, issued)).arrayBuffer())
    assert.equal(pdf.getKeywords(), printEditions[template].name)
    assert.equal(pdf.getPageCount(), 1)
    assert.deepEqual(Object.values(pdf.getPage(0).getSize()).map(Math.round), [595, 842])
    const archived = { ...invoice, snapshot: { ...invoice.snapshot, templateVersion: 2 } }
    assert.equal(paperTemplate(archived), null)
    const previous = await PDFDocument.load(await (await documentFile(archived, issued)).arrayBuffer())
    assert.equal(previous.getKeywords(), undefined)
    const editionFour = { ...invoice, snapshot: { ...invoice.snapshot, templateVersion: 4 } }
    const editionFourPdf = await PDFDocument.load(await (await documentFile(editionFour, issued)).arrayBuffer())
    assert.equal(editionFourPdf.getKeywords(), documentTemplates[template].name)
    const editionFive = { ...invoice, snapshot: { ...invoice.snapshot, templateVersion: 5 } }
    const editionFivePdf = await PDFDocument.load(await (await documentFile(editionFive, issued)).arrayBuffer())
    assert.equal(editionFivePdf.getKeywords(), {
      standar: 'Arsip', presisi: 'Lembar Teknik', klasik: 'Surat', bingkai: 'Register', kontras: 'Kop Gelap',
      formal: 'Surat Resmi',
    }[template])
  }
  const invalid = issue(initial, { ...sample('invoice'), template: '__proto__' })
  assert.equal(invalid.docs[0].snapshot.template, 'formal')
})

test('pemenggalan PDF mempertahankan seluruh karakter nama barang dan kode tanpa spasi', async () => {
  const pdf = await PDFDocument.create()
  const font = await pdf.embedFont(StandardFonts.HelveticaBold)
  const code = ('WWX-Ø32').repeat(21)
  const label = 'Dudukan pompa penggerak bagian kiri ' + code + ' pelat akhir'
  const lines = wrapPdfText(label, 273, font, 10.5)
  assert.ok(lines.length > 3)
  for (const line of lines) assert.ok(font.widthOfTextAtSize(line, 10.5) <= 273)
  assert.equal(lines.join('').replace(/\s/g, ''), label.replace(/\s/g, ''))
})

test('item dengan spesifikasi panjang dapat berlanjut ke halaman berikutnya', async () => {
  const draft = sample('invoice')
  draft.template = 'bingkai'
  draft.lines[0].detail = 'Ukur poros.\n'.repeat(59) + 'Periksa hasil akhir.'
  const issued = issue(initial, draft)
  const pdf = await PDFDocument.load(await (await documentFile(issued.docs[0], issued)).arrayBuffer())
  const [first, continuation] = pdf.getPages()
  assert.ok(continuation)
  function printed(page, word) {
    const contents = page.node.Contents()
    const stream = pdf.context.lookup(contents.get(0))
    const text = Buffer.from(decodePDFRawStream(stream).decode()).toString('ascii')
    return text.includes(Buffer.from(word).toString('hex').toUpperCase())
  }
  assert.equal(printed(first, 'Lanjutan item 1'), false)
  assert.equal(printed(continuation, 'Lanjutan item 1'), true)
  assert.equal(printed(continuation, 'Uraian pekerjaan atau barang'), true)
  assert.equal(printed(continuation, 'Bubut badan kopling'), true)
})

test('PDF A4 mempertahankan ukuran dan item panjang melintasi beberapa halaman', async () => {
  const draft = sample('invoice')
  draft.customer.name = 'PT Contoh — Pesanan Ａ'
  draft.lines = Array.from({ length: 88 }, (_, index) => ({ ...newLine(), label: 'Pekerjaan ' + (index + 1), price: 12_000,
    detail: 'Bubut poros Ø32 mm; finishing dan pengemasan. '.repeat(8),
  }))
  const state = issue(initial, draft)
  const pdf = await documentFile(state.docs[0], state)
  const parsed = await PDFDocument.load(await pdf.arrayBuffer())
  assert.ok(pdf.name.startsWith('INV-'))
  assert.ok(parsed.getPageCount() > 3)
  for (const page of parsed.getPages()) {
    assert.equal(Math.round(page.getWidth()), 595)
    assert.equal(Math.round(page.getHeight()), 842)
  }
})

test('API menolak akses tanpa identitas atau PIN dan mencegah pembayaran ganda saat permintaan diulang', async () => {
  const DB = await localDatabase()
  const origin = 'https://preview.satuarah.example'
  const call = (path, { owner = 'owner-one', cookie, body, spoof } = {}) => {
    const headers = new Headers()
    if (owner) headers.set('oai-authenticated-user-id', owner)
    if (cookie) headers.set('cookie', cookie)
    if (body) { headers.set('origin', spoof ?? origin); headers.set('content-type', 'application/json') }
    return worker.fetch(new Request(origin + path, { headers, method: body ? 'POST' : 'GET', body: body && JSON.stringify(body) }), { DB })
  }
  assert.deepEqual(await (await call('/api/ready', { owner: '' })).json(), { ready: true })
  assert.equal((await call('/api/state', { owner: '' })).status, 401)
  assert.equal((await call('/api/state')).status, 401)
  assert.equal((await call('/api/session', { body: { pin: '418306', confirm: '418306' }, spoof: 'https://elsewhere.example' })).status, 403)
  const session = await call('/api/session', { body: { pin: '418306', confirm: '418306' } })
  assert.equal(session.status, 200)
  const cookie = session.headers.get('set-cookie').split(';')[0]
  const recovery = (await session.json()).recovery
  assert.match(recovery, /^(?:[A-F0-9]{8}-){3}[A-F0-9]{8}$/)
  assert.match(session.headers.get('set-cookie'), /Secure; HttpOnly; SameSite=Strict/)
  assert.equal((await call('/api/state', { owner: 'owner-two', cookie })).status, 401)
  const save = (action, operation = id()) => call('/api/state', { cookie, body: { operation, action } })
  assert.equal((await save({ type: 'profile', profile: initial.profile })).status, 200)
  const invoice = sample('invoice')
  assert.equal((await save({ type: 'issue', doc: invoice, expected: 0 })).status, 200)
  const operation = id()
  const concurrent = await Promise.all([save(payment(invoice, 5_000_000), operation), save(payment(invoice, 5_000_000), operation)])
  for (const response of concurrent) assert.equal(response.status, 200)
  const state = await (await call('/api/state', { cookie })).json()
  assert.equal(state.entries.length, 1)
  assert.equal(state.entries[0].amount, 5_000_000)
  const recovered = await call('/api/session', { body: { pin: '291584', confirm: '291584', recovery } })
  assert.equal(recovered.status, 200)
  const recoveredCookie = recovered.headers.get('set-cookie').split(';')[0]
  assert.equal((await call('/api/state', { cookie })).status, 401)
  assert.equal((await call('/api/session', { body: { pin: '418306' } })).status, 401)
  assert.equal((await call('/api/session', { body: { pin: '291584', confirm: '291584', recovery } })).status, 401)
  const renewed = await call('/api/activity', { cookie: recoveredCookie, body: {} })
  assert.equal(renewed.status, 200)
  const { validUntil } = await renewed.json()
  assert.ok(validUntil > Date.now() + sessionIdleMs - 1000)
  await DB.prepare('UPDATE garage_sessions SET idle_expires = ? WHERE owner = ?').bind(Date.now() - 1, 'owner-one').run()
  assert.equal((await call('/api/activity', { cookie: recoveredCookie, body: {} })).status, 401)
  assert.equal((await call('/api/state', { cookie: recoveredCookie })).status, 401)
  const finalLogin = await call('/api/session', { body: { pin: '291584' } })
  assert.equal(finalLogin.status, 200)
  const finalCookie = finalLogin.headers.get('set-cookie').split(';')[0]
  assert.equal((await call('/api/lock', { cookie: finalCookie, body: {} })).status, 200)
  assert.equal((await call('/api/state', { cookie: recoveredCookie })).status, 401)
})

test('CRUD draf dan arsip dokumen terbit menjaga versi, pembayaran, dan nomor seri', () => {
  const draft = sample('estimate')
  let state = apply(initial, { type: 'save', doc: draft, expected: 0 }, id())
  state = apply(state, { type: 'save', doc: { ...state.docs[0], title: 'Judul diubah' }, expected: 1 }, id())
  assert.equal(state.docs[0].title, 'Judul diubah')
  assert.throws(() => apply(state, { type: 'discard', id: draft.id, expected: 1 }, id()), /telah berubah/)
  state = apply(state, { type: 'discard', id: draft.id, expected: 2 }, id())
  assert.equal(state.docs.length, 0)

  state = issue(state, sample('estimate'))
  const issued = state.docs[0]
  assert.throws(() => apply(state, { type: 'delete', id: issued.id, expected: issued.version }, id()), /Arsipkan/)
  state = apply(state, { type: 'archive', id: issued.id, expected: issued.version }, id())
  assert.equal(filterArchive(state, '', 'Semua', '').length, 0)
  assert.equal(filterArchive(state, '', 'Diarsipkan', '')[0].id, issued.id)
  assert.deepEqual(state.docs[0].snapshot, issued.snapshot)
  state = apply(state, { type: 'restore', id: issued.id, expected: state.docs[0].version }, id())
  assert.equal(filterArchive(state, '', 'Semua', '')[0].id, issued.id)
  state = apply(state, { type: 'archive', id: issued.id, expected: state.docs[0].version }, id())
  state = apply(state, { type: 'delete', id: issued.id, expected: state.docs[0].version }, id())
  assert.notEqual(issue(state, sample('estimate')).docs[0].number, issued.number)

  state = issue(state, sample('note'))
  const note = state.docs[0]
  state = apply(state, { type: 'archive', id: note.id, expected: note.version }, id())
  assert.deepEqual(state.entries[0].ledger, note.ledger)
  assert.throws(() => apply(state, { type: 'delete', id: note.id, expected: state.docs[0].version }, id()), /pembayaran/)
})

test('rekening dapat ditambahkan ke dokumen lama tanpa mengganti nomor atau pembayaran', async () => {
  const draft = { ...sample('invoice'), paidOnIssue: true }
  let state = issue(initial, draft)
  const old = state.docs[0]
  const profile = { ...state.profile, bank: 'Bank Uji', account: '001002003', accountName: 'Penerbit Uji' }
  state = apply(state, { type: 'profile', profile }, id())
  assert.equal(state.docs[0].snapshot.profile.account, '')
  state = apply(state, { type: 'attach-bank', id: old.id, expected: old.version }, id())
  const attached = state.docs[0]
  assert.equal(attached.number, old.number)
  assert.equal(attached.snapshot.paid, old.snapshot.paid)
  assert.deepEqual(attached.snapshot.history, old.snapshot.history)
  assert.equal(attached.snapshot.profile.account, profile.account)
  assert.throws(() => apply(state, { type: 'attach-bank', id: old.id, expected: attached.version }, id()), /sudah memuat/)
  state = apply(state, { type: 'profile', profile: { ...profile, account: '111222333' } }, id())
  assert.equal(state.docs[0].snapshot.profile.account, '001002003')
  const pdf = await PDFDocument.load(await (await documentFile(attached, state)).arrayBuffer())
  const contents = pdf.getPages().map(page => Buffer.from(decodePDFRawStream(pdf.context.lookup(page.node.Contents().get(0))).decode()).toString('ascii')).join(' ')
  const hex = value => Buffer.from(value).toString('hex').toUpperCase()
  assert.ok(contents.includes(hex('Rekening bengkel')))
  assert.ok(contents.includes(hex('001002003')))
  assert.ok(!contents.includes(hex('111222333')))
})

test('hapus data contoh hanya menghilangkan transaksi awal yang belum diubah', () => {
  const sampleInvoice = newDocument('invoice')
  Object.assign(sampleInvoice, { title: 'Fabrikasi dudukan pompa', description: 'Data contoh portofolio.', paidOnIssue: false })
  sampleInvoice.customer.name = 'PT Contoh Teknik'
  Object.assign(sampleInvoice.lines[0], { label: 'Dudukan baja 8 mm', detail: 'Potong, las, dan periksa kelurusan.', qty: '2', unit: 'set', price: 425_000 })
  let state = issue(initial, sampleInvoice)
  state = apply(state, { ...payment(sampleInvoice, 300_000), note: 'Contoh uang muka' }, id())
  const sampleDoc = state.docs[0]
  const action = { type: 'remove-example', id: sampleDoc.id, expected: sampleDoc.version }
  const realPayment = apply(state, payment(sampleDoc, 50_000), id())
  assert.throws(() => apply(realPayment, action, id()), /perubahan transaksi/)
  assert.throws(() => apply(state, { ...action, expected: 0 }, id()), /telah berubah/)
  const removed = apply(state, action, id())
  assert.equal(removed.docs.length, 0)
  assert.equal(removed.entries.length, 0)
  assert.notEqual(issue(removed, sample('invoice')).docs[0].number, sampleDoc.number)
})
