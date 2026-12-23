import { PDFDocument, StandardFonts, rgb, type PDFFont } from 'pdf-lib'
import { BUSINESS_NAME } from './branding.ts'
import { composeEditionFive } from './pdf-edition-five.ts'
import { currentTemplateVersion, documentTemplates } from './document-templates.ts'
import { balances, formatDate, lineTotal, paperTemplate, paperTitle, rupiah, type Doc, type State } from './model.ts'

const pageSize: [number, number] = [595.28, 841.89]
const [width, height] = pageSize
const edge = 45
const archivedPalette = {
  ink: rgb(.12, .121, .115), muted: rgb(.36, .345, .32), pale: rgb(.965, .955, .935),
  rule: rgb(.86, .84, .80), accent: rgb(.31, .22, .16),
}

function pdfColor(hex: string) {
  const value = Number.parseInt(hex.slice(1), 16)
  return rgb((value >> 16) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255)
}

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
  const edition = doc.snapshot ? doc.snapshot.templateVersion ?? 0 : currentTemplateVersion
  if (edition >= 5) return composeEditionFive(doc, state, edition)
  if (doc.snapshot && !doc.snapshot.templateVersion) {
    const legacy = await import('./pdf-legacy.ts')
    return legacy.documentFile(doc, state)
  }
  const pdf = await PDFDocument.create()
  const template = paperTemplate(doc)
  const theme = template ? documentTemplates[template] : null
  const currentEdition = !doc.snapshot || (doc.snapshot.templateVersion ?? 0) >= 4
  const { ink, muted, pale, rule, accent } = theme ? {
    ink: pdfColor(theme.ink), muted: pdfColor(theme.muted), pale: pdfColor(theme.fill),
    rule: pdfColor(theme.rule), accent: pdfColor(theme.accent),
  } : archivedPalette
  const regular = await pdf.embedFont(StandardFonts.Helvetica)
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold)
  const display = template === 'klasik' ? await pdf.embedFont(StandardFonts.TimesRomanBold) : bold
  const white = rgb(1, 1, 1)
  const title = paperTitle(doc)
  const money = balances(doc, state, true)
  const profile = money.profile
  pdf.setTitle(title + ' ' + doc.number)
  pdf.setAuthor(profile.name || BUSINESS_NAME)
  if (theme) pdf.setKeywords([theme.name])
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
  const contentWidth = width - edge * 2
  let logo
  if (profile.logo) {
    try {
      logo = profile.logo.startsWith('data:image/png') ? await pdf.embedPng(profile.logo) : await pdf.embedJpg(profile.logo)
    } catch { /* The text identity remains legible if a logo file is invalid. */ }
  }

  if (template === 'klasik') {
    line(y + 8)
    y -= 13
    const center = (value: string, size: number, font: PDFFont, color = ink) => {
      for (const text of wrap(value, contentWidth - 50, font, size)) {
        draw(text, (width - font.widthOfTextAtSize(text, size)) / 2, y, size, font, color)
        y -= size + 5
      }
    }
    if (logo) {
      const scale = Math.min(30 / logo.height, 68 / logo.width)
      page.drawImage(logo, { x: (width - logo.width * scale) / 2, y: y - logo.height * scale, width: logo.width * scale, height: logo.height * scale })
      y -= logo.height * scale + 17
    }
    center(profile.name || BUSINESS_NAME, 14, bold)
    if (profile.address || profile.phone) center([profile.address, profile.phone].filter(Boolean).join('  ·  '), 9, regular, muted)
    y -= 22
    center(title, 34, display, accent)
    center(doc.number || 'DRAF', 10, regular, muted)
    y -= 5
  } else if (template === 'kontras') {
    page.drawRectangle({ x: edge, y: y - 55, width: currentEdition ? 332 : contentWidth, height: 67, color: accent })
    draw(title, edge + 16, y - 18, 30, display, white)
    right(doc.number || 'DRAF', width - edge - 17, y - 36, 10, regular, currentEdition ? accent : white)
    y -= 78
    const companyX = logo ? edge + 64 : edge
    if (logo) {
      const scale = Math.min(36 / logo.height, 48 / logo.width)
      page.drawImage(logo, { x: edge, y: y - 20, width: logo.width * scale, height: logo.height * scale })
    }
    const companyEnd = block(profile.name || BUSINESS_NAME, companyX, y, contentWidth - (companyX - edge), 17, bold)
    const contact = [profile.address, profile.phone].filter(Boolean).join('\n')
    y = Math.min(contact ? block(contact, companyX, companyEnd - 2, contentWidth - (companyX - edge), 9, regular, muted) : companyEnd, y - 26) - 6
  } else {
    if (template === 'presisi') {
      page.drawRectangle({ x: edge, y: y + 8, width: contentWidth, height: 2, color: rule })
      page.drawRectangle({ x: edge, y: y + 8, width: 93, height: 2, color: accent })
    } else {
      page.drawLine({ start: { x: edge, y: y + 9 }, end: { x: width - edge, y: y + 9 }, color: template ? accent : ink, thickness: template ? 1 : 1.2 })
    }
    y -= 19
    let companyX = edge
    if (logo) {
      const scale = Math.min(36 / logo.height, 46 / logo.width)
      page.drawImage(logo, { x: edge, y: y - 19, width: logo.width * scale, height: logo.height * scale })
      companyX += 57
    }
    const companyEnd = block(profile.name || BUSINESS_NAME, companyX, y, 246 - (companyX - edge), 17, bold)
    const addressEnd = profile.address ? block(profile.address, companyX, companyEnd - 2, 220 - (companyX - edge), 9, regular, muted) : companyEnd
    const phoneEnd = profile.phone ? block(profile.phone, companyX, addressEnd, 220, 9, regular, muted) : addressEnd
    right(title, width - edge, y - 1, 27, display, template ? accent : ink)
    right(doc.number || 'DRAF', width - edge, y - 23, 10, regular, muted)
    y = Math.min(phoneEnd, y - 38) - 11
  }
  line(y)
  y -= 21
  const contact = [doc.customer.address, doc.customer.phone].filter(Boolean).join('\n')
  const meta = [formatDate(doc.date), doc.due ? (doc.kind === 'estimate' ? 'Berlaku sampai ' : 'Jatuh tempo ') + formatDate(doc.due) : '',
    money.reference ? 'Ref. ' + money.reference : ''].filter(Boolean).join('\n')
  const framed = template === 'bingkai'
  const left = framed ? edge + 13 : edge
  const leftWidth = framed ? 230 : 245
  const rightWidth = framed ? 199 : 218
  if (framed) {
    const customerDepth = wrap(doc.customer.name, leftWidth, bold, 12).length * 16
    const contactDepth = contact ? wrap(contact, leftWidth, regular, 9).length * 13 : 0
    const datesDepth = wrap(meta, rightWidth, regular, 9).length * 13
    const depth = Math.max(customerDepth + contactDepth, datesDepth) + 37
    page.drawRectangle({ x: edge, y: y + 12 - depth, width: contentWidth, height: depth, color: pale, borderColor: rule, borderWidth: .7 })
    if (currentEdition) page.drawRectangle({ x: edge, y: y + 12 - depth, width: 3, height: depth, color: accent })
  }
  draw('PELANGGAN', left, y, 8, bold, muted)
  draw('TANGGAL DOKUMEN', 335, y, 8, bold, muted)
  const customerEnd = block(doc.customer.name, left, y - 17, leftWidth, 12, bold)
  const leftEnd = contact ? block(contact, left, customerEnd - 1, framed ? leftWidth : 240, 9, regular, muted) : customerEnd
  const rightEnd = block(meta, 335, y - 17, rightWidth, 9, regular, ink)
  y = Math.min(leftEnd, rightEnd) - (framed ? 22 : 13)
  flowText('PEKERJAAN', 8, bold, muted)
  flowText(doc.title, 15, bold)
  y -= 11

  function tableHead() {
    const inverse = template === 'kontras'
    const color = inverse ? white : ink
    if (template === 'klasik' || (currentEdition && template === 'standar')) {
      line(y + 11)
      line(y - 10)
    } else {
      page.drawRectangle({ x: edge, y: y - 10, width: contentWidth, height: 23, color: inverse ? accent : pale })
    }
    draw('Uraian', edge + 8, y - 2, 9, bold, color)
    right('Qty', 348, y - 2, 9, bold, color)
    right('Harga', 448, y - 2, 9, bold, color)
    right('Subtotal', width - edge - 8, y - 2, 9, bold, color)
    y -= 28
  }
  function itemGrid(top: number, bottom: number) {
    for (const x of [288, 358, 458]) page.drawLine({
      start: { x, y: top }, end: { x, y: bottom }, color: rule, thickness: .5,
    })
  }

  if (doc.lines.length) {
    if (template && y < edge + 75) nextPage()
    tableHead()
    for (const item of doc.lines) {
      const names = wrap(item.label, 226, bold, 10)
      const specs = item.detail ? wrap(item.detail, 226, regular, 9) : []
      const quantity = item.qty + ' ' + item.unit
      const quantities = template ? wrap(quantity, 54, regular, 9) : [quantity]
      const itemHeight = Math.max(names.length * 14 + specs.length * 13, quantities.length * 13)
      if (y - itemHeight < edge + 48 && (!template || itemHeight < height - 2 * edge - 115)) { nextPage(); tableHead() }
      if (y < edge + 43) { nextPage(); tableHead() }
      const rowPage = page
      const rowTop = y
      quantities.forEach((quantityLine, index) => right(quantityLine, 348, rowTop - index * 13, 9))
      right(rupiah(item.price), 448, y, 9)
      right(rupiah(lineTotal(item)), width - edge - 8, y, 9, bold)
      for (const name of names) {
        if (y < edge + 26) { nextPage(); tableHead() }
        draw(name, edge + 8, y, 10, bold)
        y -= 14
      }
      for (const spec of specs) {
        if (y < edge + 26) { nextPage(); tableHead() }
        draw(spec, edge + 8, y, 9, regular, muted)
        y -= 13
      }
      if (template && page === rowPage) {
        y = Math.min(y, rowTop - quantities.length * 13)
        if (template === 'presisi') itemGrid(rowTop + 12, y + 5)
      }
      line(y + 5)
      y -= 13
    }
  }
  if (y < edge + 118) nextPage()
  y -= 8
  const totalRow = (label: string, value: number, active = false) => {
    const inverse = active && template === 'kontras'
    if (active && currentEdition && template === 'standar') {
      page.drawLine({ start: { x: 297, y: y + 13 }, end: { x: width - edge, y: y + 13 }, color: accent, thickness: .85 })
    } else if (active) page.drawRectangle({ x: 297, y: y - 7, width: width - edge - 297, height: 24, color: inverse ? accent : pale })
    draw(label, 306, y, 10, active ? bold : regular, inverse ? white : ink)
    right(rupiah(value), width - edge - 8, y, 11, bold, inverse ? white : active ? accent : ink)
    y -= 25
  }
  if (doc.kind === 'estimate' || doc.kind === 'note') {
    totalRow(doc.kind === 'estimate' ? 'Total estimasi' : 'Total dibayar', money.total, true)
  } else if (template && doc.kind === 'receipt') {
    totalRow('Nilai transaksi', money.total)
    totalRow('Total diterima', money.paid, true)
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
