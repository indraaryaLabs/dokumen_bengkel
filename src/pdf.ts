import { PDFDocument, StandardFonts, rgb, type PDFFont } from 'pdf-lib'
import { BUSINESS_NAME } from './branding.ts'
import { balances, formatDate, lineTotal, paperTitle, rupiah, type Doc, type State } from './model.ts'

const pageSize: [number, number] = [595.28, 841.89]
const [width, height] = pageSize
const edge = 45
const ink = rgb(.12, .121, .115)
const muted = rgb(.36, .345, .32)
const pale = rgb(.965, .955, .935)
const rule = rgb(.86, .84, .80)
const accent = rgb(.31, .22, .16)

function compatible(text: string, font: PDFFont) {
  const clean = text.replace(/\t/g, ' ').replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '')
  try { font.encodeText(clean.replace(/\n/g, ' ')); return clean }
  catch {
    return Array.from(clean).map(character => {
      if (character === '\n') return character
      try { font.encodeText(character); return character }
      catch {
        const fallback = character.normalize('NFKD').replace(/[^\x20-\x7E]/g, '')
        return fallback || '?'
      }
    }).join('')
  }
}

function wrap(value: string, max: number, font: PDFFont, size: number) {
  const text = compatible(value, font)
  const lines: string[] = []
  for (const paragraph of text.split(/\r?\n/)) {
    let line = ''
    for (const word of paragraph.split(/\s+/)) {
      const joined = line ? line + ' ' + word : word
      if (font.widthOfTextAtSize(joined, size) <= max) { line = joined; continue }
      if (line) lines.push(line)
      line = ''
      for (const character of word) {
        if (line && font.widthOfTextAtSize(line + character, size) > max) { lines.push(line); line = '' }
        line += character
      }
    }
    lines.push(line)
  }
  return lines
}

export async function documentFile(doc: Doc, state: State) {
  if (doc.snapshot && !doc.snapshot.templateVersion) {
    const legacy = await import('./pdf-legacy.ts')
    return legacy.documentFile(doc, state)
  }
  const pdf = await PDFDocument.create()
  const regular = await pdf.embedFont(StandardFonts.Helvetica)
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold)
  const title = paperTitle(doc)
  const money = balances(doc, state, true)
  const profile = money.profile
  pdf.setTitle(title + ' ' + doc.number)
  pdf.setAuthor(profile.name || BUSINESS_NAME)
  let page = pdf.addPage(pageSize)
  let y = height - edge
  function draw(value: string, x: number, at: number, size = 10, font = regular, color = ink) {
    if (value) page.drawText(compatible(value.replace(/\r?\n/g, ' '), font), { x, y: at, size, font, color })
  }
  function right(value: string, x: number, at: number, size = 10, font = regular, color = ink) {
    draw(value, x - font.widthOfTextAtSize(compatible(value, font), size), at, size, font, color)
  }
  function line(at: number) {
    page.drawLine({ start: { x: edge, y: at }, end: { x: width - edge, y: at }, color: rule, thickness: .75 })
  }
  function nextPage() {
    page = pdf.addPage(pageSize)
    y = height - edge
    draw(title + '  ' + doc.number, edge, y, 10, bold, accent)
    y -= 14
    line(y)
    y -= 23
  }
  function block(value: string, x: number, at: number, max: number, size = 10, font = regular, color = ink) {
    let current = at
    for (const text of wrap(value, max, font, size)) { draw(text, x, current, size, font, color); current -= size + 4 }
    return current
  }
  function flowText(value: string, size = 10, font = regular, color = ink) {
    for (const text of wrap(value, width - edge * 2, font, size)) {
      if (y < edge + 25) nextPage()
      draw(text, edge, y, size, font, color)
      y -= size + 5
    }
  }
  page.drawLine({ start: { x: edge, y: y + 9 }, end: { x: width - edge, y: y + 9 }, color: ink, thickness: 1.2 })
  y -= 19
  let companyX = edge
  if (profile.logo) {
    try {
      const logo = profile.logo.startsWith('data:image/png') ? await pdf.embedPng(profile.logo) : await pdf.embedJpg(profile.logo)
      const scale = Math.min(36 / logo.height, 46 / logo.width)
      page.drawImage(logo, { x: edge, y: y - 19, width: logo.width * scale, height: logo.height * scale })
      companyX += 57
    } catch { /* The text identity remains legible if a logo file is invalid. */ }
  }
  const companyEnd = block(profile.name || BUSINESS_NAME, companyX, y, 246 - (companyX - edge), 17, bold)
  const addressEnd = profile.address ? block(profile.address, companyX, companyEnd - 2, 220 - (companyX - edge), 9, regular, muted) : companyEnd
  const phoneEnd = profile.phone ? block(profile.phone, companyX, addressEnd, 220, 9, regular, muted) : addressEnd
  right(title, width - edge, y - 1, 27, bold, ink)
  right(doc.number || 'DRAF', width - edge, y - 23, 10, regular, muted)
  y = Math.min(phoneEnd, y - 38) - 11
  line(y)
  y -= 21
  draw('PELANGGAN', edge, y, 8, bold, muted)
  draw('TANGGAL DOKUMEN', 335, y, 8, bold, muted)
  const customerEnd = block(doc.customer.name, edge, y - 17, 245, 12, bold)
  const contact = [doc.customer.address, doc.customer.phone].filter(Boolean).join('\n')
  const leftEnd = contact ? block(contact, edge, customerEnd - 1, 240, 9, regular, muted) : customerEnd
  const meta = [formatDate(doc.date), doc.due ? (doc.kind === 'estimate' ? 'Berlaku sampai ' : 'Jatuh tempo ') + formatDate(doc.due) : '',
    money.reference ? 'Ref. ' + money.reference : ''].filter(Boolean).join('\n')
  const rightEnd = block(meta, 335, y - 17, 218, 9, regular, ink)
  y = Math.min(leftEnd, rightEnd) - 13
  flowText('PEKERJAAN', 8, bold, muted)
  flowText(doc.title, 15, bold)
  y -= 11

  function tableHead() {
    page.drawRectangle({ x: edge, y: y - 10, width: width - edge * 2, height: 23, color: pale })
    draw('Uraian', edge + 8, y - 2, 9, bold)
    right('Qty', 348, y - 2, 9, bold)
    right('Harga', 448, y - 2, 9, bold)
    right('Subtotal', width - edge - 8, y - 2, 9, bold)
    y -= 28
  }
  if (doc.lines.length) {
    tableHead()
    for (const item of doc.lines) {
      const names = wrap(item.label, 226, bold, 10)
      const specs = item.detail ? wrap(item.detail, 226, regular, 9) : []
      if (y - names.length * 14 - specs.length * 13 < edge + 48) { nextPage(); tableHead() }
      right(item.qty + ' ' + item.unit, 348, y, 9)
      right(rupiah(item.price), 448, y, 9)
      right(rupiah(lineTotal(item)), width - edge - 8, y, 9, bold)
      for (const name of names) { draw(name, edge + 8, y, 10, bold); y -= 14 }
      for (const spec of specs) { draw(spec, edge + 8, y, 9, regular, muted); y -= 13 }
      line(y + 5)
      y -= 13
    }
  }
  if (y < edge + 118) nextPage()
  y -= 8
  const totalRow = (label: string, value: number, active = false) => {
    if (active) page.drawRectangle({ x: 297, y: y - 7, width: width - edge - 297, height: 24, color: pale })
    draw(label, 306, y, 10, active ? bold : regular)
    right(rupiah(value), width - edge - 8, y, 11, bold, active ? accent : ink)
    y -= 25
  }
  if (doc.kind === 'estimate' || doc.kind === 'note') {
    totalRow(doc.kind === 'estimate' ? 'Total estimasi' : 'Total dibayar', money.total, true)
  } else {
    totalRow('Nilai transaksi', money.total)
    totalRow('Sudah diterima', money.paid)
    totalRow('Sisa tagihan', money.remaining, true)
  }
  if (doc.lead) flowText('Estimasi pengerjaan  ' + doc.lead, 9)
  if (doc.kind === 'note' || (doc.kind === 'receipt' && !money.history.length)) flowText('Dibayar melalui ' + doc.method, 9)
  if (doc.kind === 'receipt' && money.history.length) {
    flowText('Riwayat pembayaran', 10, bold)
    for (const entry of money.history) flowText(formatDate(entry.date) + '  ·  ' + (entry.amount < 0 ? 'Koreksi' : entry.method) + '  ·  ' + rupiah(entry.amount), 9)
    y -= 8
  }
  if ((doc.kind === 'invoice' || doc.kind === 'balance') && money.remaining && profile.account) {
    flowText('Rekening pembayaran', 10, bold)
    flowText([profile.bank, profile.account, profile.accountName].filter(Boolean).join('  ·  '), 9)
    y -= 8
  }
  if (doc.description) { flowText('Catatan', 10, bold); flowText(doc.description, 9) }
  const pages = pdf.getPages()
  for (const [index, sheet] of pages.entries()) {
    sheet.drawLine({ start: { x: edge, y: 33 }, end: { x: width - edge, y: 33 }, color: rule, thickness: .75 })
    sheet.drawText(compatible(doc.number || 'DRAF', regular), { x: edge, y: 21, size: 8, font: regular, color: muted })
    const pagination = (index + 1) + ' / ' + pages.length
    sheet.drawText(pagination, { x: width - edge - regular.widthOfTextAtSize(pagination, 8), y: 21, size: 8, font: regular, color: muted })
  }
  const bytes = await pdf.save()
  return new File([new Uint8Array(bytes).buffer], (doc.number || 'Draf') + '-' + title.replace(/\s+/g, '-') + '.pdf', { type: 'application/pdf' })
}
