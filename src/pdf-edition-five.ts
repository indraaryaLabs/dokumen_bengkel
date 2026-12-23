import { PDFDocument, StandardFonts, rgb, type PDFFont } from 'pdf-lib'
import { BUSINESS_NAME } from './branding.ts'
import { normalizeTemplate, templateStyle } from './document-templates.ts'
import { balances, formatDate, lineTotal, paperTitle, rupiah, type Doc, type State } from './model.ts'
import { pdfText, wrapPdfText } from './pdf-text.ts'

const width = 595.28
const height = 841.89
const edge = 42
const bottom = 62
const rightEdge = width - edge
const contentWidth = rightEdge - edge
const white = rgb(1, 1, 1)
const colorFromHex = (hex: string) => {
  const c = Number.parseInt(hex.slice(1), 16)
  return rgb((c >> 16) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255)
}

export async function composeEditionFive(doc: Doc, state: State) {
  const pdf = await PDFDocument.create()
  const template = normalizeTemplate(doc.snapshot?.template ?? doc.template)
  const design = templateStyle(template, 5)
  const ink = colorFromHex(design.ink)
  const muted = colorFromHex(design.muted)
  const accent = colorFromHex(design.accent)
  const rule = colorFromHex(design.rule)
  const wash = colorFromHex(design.fill)
  const regular = await pdf.embedFont(template === 'klasik' ? StandardFonts.TimesRoman : StandardFonts.Helvetica)
  const bold = await pdf.embedFont(template === 'klasik' ? StandardFonts.TimesRomanBold : StandardFonts.HelveticaBold)
  const mono = template === 'presisi' ? await pdf.embedFont(StandardFonts.Courier) : regular
  const title = paperTitle(doc)
  const reference = doc.number || 'DRAF'
  const money = balances(doc, state, true)
  const issuer = money.profile
  const company = issuer.name || BUSINESS_NAME
  const hasRows = doc.kind === 'estimate' || doc.kind === 'invoice' || doc.kind === 'note'
  const columns = { description: edge + 9, quantity: edge + 328, price: edge + 420, subtotal: rightEdge - 9 }
  const rowLeading = 14
  const rowGap = 11
  const headerDepth = 26
  const fullTableDepth = height - edge - 31 - headerDepth - bottom
  let page = pdf.addPage([width, height])
  let y = height - edge
  pdf.setTitle((doc.number || 'Draf') + ' · ' + doc.title)
  pdf.setAuthor(company)
  pdf.setKeywords([design.name])

  function draw(value: string, x: number, baseline: number, size = 10, font = regular, color = ink) {
    if (value) page.drawText(pdfText(value, font).replace(/\n/g, ' '), { x, y: baseline, size, font, color })
  }

  function fit(value: string, max: number, size: number, font: PDFFont) {
    const measured = font.widthOfTextAtSize(pdfText(value, font).replace(/\n/g, ' '), size)
    return measured > max ? size * max / measured : size
  }

  function right(value: string, x: number, baseline: number, size = 10, font = regular, color = ink, max = contentWidth) {
    const fitted = fit(value, max, size, font)
    const measured = font.widthOfTextAtSize(pdfText(value, font).replace(/\n/g, ' '), fitted)
    draw(value, x - measured, baseline, fitted, font, color)
  }

  function centered(value: string, baseline: number, size: number, font: PDFFont, color = ink) {
    draw(value, (width - font.widthOfTextAtSize(pdfText(value, font), size)) / 2, baseline, size, font, color)
  }

  function line(at: number, color = rule, start = edge, end = rightEdge) {
    page.drawLine({ start: { x: start, y: at }, end: { x: end, y: at }, color, thickness: .72 })
  }

  function newPage() {
    page = pdf.addPage([width, height])
    y = height - edge
    draw(title, edge, y, 11, bold, accent)
    right(reference, rightEdge, y, 9, mono, muted)
    line(y - 12)
    y -= 31
  }

  function space(required: number) {
    if (y - required < bottom) newPage()
  }

  function flow(value: string, size = 10, font = regular, color = ink, leading = 15) {
    for (const text of wrapPdfText(value, contentWidth, font, size)) {
      space(leading)
      draw(text, edge, y, size, font, color)
      y -= leading
    }
  }

  // Each theme gives the document a different first-page masthead and hierarchy.
  if (template === 'kontras') {
    page.drawRectangle({ x: edge, y: y - 59, width: contentWidth, height: 67, color: accent })
    draw(title, edge + 16, y - 28, fit(title, contentWidth - 158, 32, bold), bold, white)
    right(reference, rightEdge - 15, y - 25, 10, mono, white)
    y -= 82
  } else if (template === 'klasik') {
    line(y + 5, accent, edge + 76, rightEdge - 76)
    centered(company, y - 15, fit(company, contentWidth - 152, 13, bold), bold, accent)
    centered(title, y - 61, 37, bold)
    centered(reference, y - 85, 10, regular, muted)
    line(y - 99, rule, edge + 76, rightEdge - 76)
    y -= 125
  } else if (template === 'presisi') {
    page.drawRectangle({ x: edge, y: y - 51, width: 4, height: 59, color: accent })
    draw(title.toUpperCase(), edge + 15, y - 15, fit(title.toUpperCase(), contentWidth - 146, 24, bold), bold)
    right(reference, rightEdge, y - 12, 11, mono, accent)
    line(y - 31, accent, edge + 15)
    y -= 58
  } else if (template === 'bingkai') {
    const split = edge + 187
    page.drawRectangle({ x: edge, y: y - 53, width: 170, height: 58, color: wash })
    draw('Nomor dokumen', edge + 11, y - 14, 9, regular, muted)
    draw(reference, edge + 11, y - 34, 12, bold, accent)
    draw(title, split, y - 27, fit(title, rightEdge - split, 29, bold), bold)
    line(y - 54, accent, split)
    y -= 77
  } else {
    draw(company, edge, y, fit(company, contentWidth - 140, 14, bold), bold)
    right(reference, rightEdge, y, 10, mono, muted)
    y -= 35
    draw(title, edge, y, 36, bold)
    line(y - 12, accent)
    y -= 40
  }

  if (issuer.logo) {
    try {
      const logo = issuer.logo.startsWith('data:image/png') ? await pdf.embedPng(issuer.logo) : await pdf.embedJpg(issuer.logo)
      const scale = Math.min(30 / logo.height, 54 / logo.width)
      page.drawImage(logo, { x: edge, y: y - logo.height * scale, width: logo.width * scale, height: logo.height * scale })
      y -= logo.height * scale + 13
    } catch { /* Issuer information is still printed when a logo cannot be decoded. */ }
  }

  const customerX = template === 'bingkai' ? edge + 181 : edge + 182
  const dateX = rightEdge - 135
  const contactLines = [company, issuer.address, issuer.phone].filter(Boolean)
  const recipientLines = [doc.customer.name, doc.customer.address, doc.customer.phone].filter(Boolean)
  const dates = [formatDate(doc.date), doc.due && (doc.kind === 'estimate' ? 'Berlaku sampai ' : 'Jatuh tempo ') + formatDate(doc.due),
    money.reference && 'Ref. ' + money.reference].filter(Boolean) as string[]
  const groups = [
    { x: edge, max: customerX - edge - 16, label: 'Penerbit', values: contactLines },
    { x: customerX, max: dateX - customerX - 14, label: 'Pelanggan', values: recipientLines },
    { x: dateX, max: rightEdge - dateX, label: 'Tanggal dokumen', values: dates },
  ].map(group => ({
    ...group,
    lines: group.values.flatMap((value, index) => {
      const font = index === 0 ? bold : regular
      return wrapPdfText(value, group.max, font, 9.5).map(text => ({ text, font, color: index === 0 ? ink : muted }))
    }),
  }))
  space(45)
  for (const group of groups) draw(group.label, group.x, y, 8.5, regular, muted)
  y -= 17
  for (let index = 0; index < Math.max(...groups.map(group => group.lines.length)); index++) {
    space(13)
    for (const group of groups) {
      const entry = group.lines[index]
      if (entry) draw(entry.text, group.x, y, 9.5, entry.font, entry.color)
    }
    y -= 13
  }
  y -= 14
  if (doc.title) {
    space(37)
    flow('Pekerjaan', 8.5, regular, muted, 14)
    flow(doc.title, 16, bold, ink, 21)
    y -= 9
  }

  function tableHead() {
    if (template === 'kontras' || template === 'bingkai') {
      page.drawRectangle({ x: edge, y: y - 8, width: contentWidth, height: 25, color: template === 'kontras' ? accent : wash })
    } else {
      line(y + 14, template === 'presisi' ? accent : rule)
      line(y - 8)
    }
    const tableInk = template === 'kontras' ? white : muted
    draw('Uraian pekerjaan atau barang', columns.description, y, 8.5, bold, tableInk)
    right('Jumlah', columns.quantity, y, 8.5, bold, tableInk)
    right('Harga satuan', columns.price, y, 8.5, bold, tableInk)
    right('Subtotal', columns.subtotal, y, 8.5, bold, tableInk)
    y -= headerDepth
  }

  if (hasRows && doc.lines.length) {
    let needsHeader = true
    for (const [row, item] of doc.lines.entries()) {
      const quantityWidth = 59
      const descriptionWidth = columns.quantity - columns.description - quantityWidth - 12
      const description = [
        ...wrapPdfText(item.label, descriptionWidth, bold, 10.5).map(text => ({ text, font: bold, color: ink, size: 10.5 })),
        ...(item.detail ? wrapPdfText(item.detail, descriptionWidth, regular, 9.5).map(text => ({ text, font: regular, color: muted, size: 9.5 })) : []),
      ]
      const quantities = wrapPdfText(item.qty + ' ' + item.unit, quantityWidth, mono, 9)
      const count = Math.max(description.length, quantities.length, 1)
      // A short row stays together. A row taller than one page can continue below a new header.
      const rowHeight = count * rowLeading + rowGap
      const room = y - bottom - (needsHeader ? headerDepth : 0)
      // Keep rows intact when they fit on a fresh sheet. Split taller rows below a repeated heading.
      if (room < (rowHeight <= fullTableDepth ? rowHeight : rowLeading * 2)) {
        newPage()
        needsHeader = true
      }
      if (needsHeader) { tableHead(); needsHeader = false }
      for (let index = 0; index < count; index++) {
        if (y - rowLeading < bottom) {
          newPage()
          tableHead()
          draw('Lanjutan item ' + (row + 1), columns.description, y, 8, regular, muted)
          y -= rowLeading
          for (const name of wrapPdfText(item.label, descriptionWidth, bold, 9)) {
            draw(name, columns.description, y, 9, bold)
            y -= rowLeading
          }
          y -= 4
        }
        const entry = description[index]
        if (entry) draw(entry.text, columns.description, y, entry.size, entry.font, entry.color)
        if (quantities[index]) right(quantities[index], columns.quantity, y, 9, mono, muted)
        if (index === 0) {
          right(rupiah(item.price), columns.price, y, 9.3, regular, ink, columns.price - columns.quantity - 9)
          right(rupiah(lineTotal(item)), columns.subtotal, y, 9.5, bold, ink, columns.subtotal - columns.price - 9)
        }
        y -= rowLeading
      }
      line(y + 4)
      y -= rowGap
      if (row === doc.lines.length - 1) y -= 6
    }
  }

  const settlement = doc.kind === 'invoice' || doc.kind === 'balance'
  const receipt = doc.kind === 'receipt'
  const amountLabel = settlement ? 'Sisa tagihan' : doc.kind === 'estimate' ? 'Total estimasi' : receipt ? 'Total diterima' : 'Total dibayar'
  const amount = settlement ? money.remaining : doc.kind === 'receipt' ? money.paid : money.total
  space(settlement ? 90 : receipt ? 72 : 46)
  const amountX = rightEdge - 228
  if (settlement || receipt) {
    draw('Nilai transaksi', amountX + 12, y, 9.5, regular, muted); right(rupiah(money.total), rightEdge - 11, y, 10)
    if (settlement) {
      draw('Sudah diterima', amountX + 12, y - 18, 9.5, regular, muted)
      right(rupiah(money.paid), rightEdge - 11, y - 18, 10)
    }
    y -= settlement ? 47 : 29
  }
  page.drawRectangle({ x: amountX, y: y - 14, width: 228, height: 34, color: template === 'kontras' ? accent : wash })
  draw(amountLabel, amountX + 12, y, 10, bold, template === 'kontras' ? white : accent)
  right(rupiah(amount), rightEdge - 11, y, 13, bold, template === 'kontras' ? white : ink)
  y -= 35

  function note(label: string, value: string) {
    if (!value) return
    space(34)
    flow(label, 9.5, bold, accent)
    flow(value, 10, regular, ink, 15)
    y -= 8
  }

  note('Estimasi pengerjaan', doc.lead)
  if (doc.kind === 'note' || (doc.kind === 'receipt' && !money.history.length)) note('Dibayar melalui', doc.method)
  if (doc.kind === 'receipt' && money.history.length) {
    note('Riwayat pembayaran', money.history.map(entry => [formatDate(entry.date), entry.amount < 0 ? 'Koreksi' : entry.method, rupiah(entry.amount)].join('  ·  ')).join('\n'))
  }
  if (settlement && money.remaining && issuer.account) note('Rekening pembayaran', [issuer.bank, issuer.account, issuer.accountName].filter(Boolean).join('  ·  '))
  note('Catatan', doc.description)

  const pages = pdf.getPages()
  for (const [index, sheet] of pages.entries()) {
    sheet.drawLine({ start: { x: edge, y: 33 }, end: { x: rightEdge, y: 33 }, color: rule, thickness: .72 })
    sheet.drawText(reference, { x: edge, y: 21, size: 8, font: mono, color: muted })
    const pagination = (index + 1) + ' / ' + pages.length
    sheet.drawText(pagination, { x: rightEdge - mono.widthOfTextAtSize(pagination, 8), y: 21, size: 8, font: mono, color: muted })
  }
  const bytes = await pdf.save()
  return new File([new Uint8Array(bytes).buffer], (doc.number || 'Draf') + '-' + title.replace(/\s+/g, '-') + '.pdf', { type: 'application/pdf' })
}
