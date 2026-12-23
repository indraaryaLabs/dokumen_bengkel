import { PDFDocument, StandardFonts, rgb, type PDFFont } from 'pdf-lib'
import { BUSINESS_NAME } from './branding.ts'
import { normalizeTemplate, templateStyle } from './document-templates.ts'
import { balances, documentBank, formatDate, lineTotal, paperTitle, rupiah, workshopMark, type Doc, type State } from './model.ts'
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

export async function composeEditionFive(doc: Doc, state: State, edition = 5) {
  const pdf = await PDFDocument.create()
  const template = normalizeTemplate(doc.snapshot?.template ?? doc.template, doc.snapshot ? 'standar' : 'formal')
  const modern = edition >= 6
  const refined = edition >= 7
  const artwork = edition >= 8
  const formal = refined && template === 'formal'
  const technical = modern && template === 'presisi'
  const numbered = technical || formal
  const register = modern && template === 'bingkai'
  const statement = modern && template === 'kontras'
  const design = templateStyle(template, edition)
  const ink = colorFromHex(design.ink)
  const muted = colorFromHex(design.muted)
  const accent = colorFromHex(design.accent)
  const rule = colorFromHex(design.rule)
  const wash = colorFromHex(design.fill)
  const regular = await pdf.embedFont(template === 'klasik' || formal ? StandardFonts.TimesRoman : StandardFonts.Helvetica)
  const bold = await pdf.embedFont(template === 'klasik' || formal ? StandardFonts.TimesRomanBold : StandardFonts.HelveticaBold)
  const mono = template === 'presisi' ? await pdf.embedFont(StandardFonts.Courier) : regular
  const title = paperTitle(doc)
  const reference = doc.number || 'DRAF'
  const money = balances(doc, state, true)
  const issuer = money.profile
  const company = issuer.name || BUSINESS_NAME
  const hasRows = doc.kind === 'estimate' || doc.kind === 'invoice' || doc.kind === 'note'
  const columns = { description: edge + (numbered ? 32 : 9), quantity: edge + 328, price: edge + 420, subtotal: rightEdge - 9 }
  const rowLeading = register ? 13 : modern ? 15 : 14
  const rowGap = register ? 8 : 11
  const headerDepth = 26
  const fullTableDepth = height - edge - 31 - headerDepth - bottom
  const labelSize = modern ? 9.5 : 8.5
  const contactSize = modern ? 10.5 : 9.5
  const itemSize = register ? 10.5 : modern ? 11 : 10.5
  const detailSize = register ? 9.5 : modern ? 10 : 9.5
  const quantitySize = modern ? labelSize : 9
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

  const settlement = doc.kind === 'invoice' || doc.kind === 'balance'
  const receipt = doc.kind === 'receipt'
  const settled = refined && settlement && money.total > 0 && money.remaining === 0
  const amountLabel = settled ? 'Total dibayar' : settlement ? 'Sisa tagihan' : doc.kind === 'estimate' ? 'Total estimasi' : receipt ? 'Total diterima' : 'Total dibayar'
  const amount = settled || receipt ? money.paid : settlement ? money.remaining : money.total
  const due = artwork && doc.kind === 'estimate' ? '' : doc.due
  const dueText = due ? (doc.kind === 'estimate' ? 'Berlaku sampai ' : 'Jatuh tempo ') + formatDate(due) : ''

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

  if (formal) {
    centered(company, y - 9, fit(company, contentWidth, 17, bold), bold)
    line(y - 23, accent)
    draw(title, edge, y - 48, 18, bold)
    right(reference, rightEdge - 2, y - 47, 10, regular, muted)
    y -= 72
  } else if (statement) {
    page.drawRectangle({ x: edge, y: y - 84, width: contentWidth, height: 91, color: accent })
    draw(company, edge + 16, y - 15, fit(company, 260, 11, bold), bold, white)
    draw(title, edge + 16, y - 51, fit(title, 270, refined ? 21 : 29, bold), bold, white)
    draw(reference, edge + 16, y - 70, 9, regular, white)
    right(amountLabel, rightEdge - 16, y - 19, 9, bold, white)
    right(rupiah(amount), rightEdge - 16, y - 44, refined ? 17 : 20, bold, white, 166)
    if (dueText) right(dueText, rightEdge - 16, y - 69, 9.5, regular, white)
    y -= 111
  } else if (technical) {
    draw(company, edge, y, fit(company, 340, 12, bold), bold, accent)
    line(y - 10, accent)
    draw(title, edge, y - 43, fit(title, 345, refined ? 21 : 30, bold), bold)
    right('Nomor dokumen', rightEdge, y - 25, 8.5, regular, muted)
    right(reference, rightEdge, y - 42, 11.5, mono, accent)
    y -= 69
  } else if (register) {
    page.drawRectangle({ x: edge, y: y - 61, width: contentWidth, height: 64, borderWidth: .8, borderColor: rule })
    draw(company, edge + 12, y - 15, fit(company, 300, 11, bold), bold)
    draw(title, edge + 12, y - 43, fit(title, 325, refined ? 19 : 22, bold), bold)
    right(reference, rightEdge - 12, y - 39, 10, regular, muted)
    y -= 87
  } else if (modern && template === 'klasik') {
    draw(company, edge, y - 3, fit(company, 330, 18, bold), bold, accent)
    right(reference, rightEdge, y - 3, 10.5, regular, muted)
    line(y - 16, accent)
    line(y - 19)
    draw(title, edge, y - 65, fit(title, contentWidth, refined ? 23 : 39, bold), bold)
    y -= 92
  } else if (modern) {
    draw(company, edge, y - 10, fit(company, 245, 15, bold), bold, accent)
    right(title, rightEdge - 3, y - 19, refined ? 22 : 32, bold, ink, 250)
    right(reference, rightEdge, y - 38, 10, regular, muted)
    line(y - 52, accent)
    y -= 75
  } else if (template === 'kontras') {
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
  const dates = [formatDate(doc.date), artwork && statement ? '' : dueText,
    money.reference && 'Ref. ' + money.reference].filter(Boolean) as string[]
  const groups = [
    { x: edge, max: customerX - edge - 16, label: 'Penerbit', values: contactLines },
    { x: customerX, max: dateX - customerX - 14, label: modern && template === 'klasik' ? 'Kepada' : 'Pelanggan', values: recipientLines },
    { x: dateX, max: rightEdge - dateX, label: 'Tanggal dokumen', values: dates },
  ].map(group => ({
    ...group,
    lines: group.values.flatMap((value, index) => {
      const font = index === 0 ? bold : regular
      return wrapPdfText(value, group.max, font, contactSize).map(text => ({ text, font, color: index === 0 ? ink : muted }))
    }),
  }))
  space(45)
  for (const group of groups) draw(group.label, group.x, y, labelSize, regular, muted)
  y -= 17
  for (let index = 0; index < Math.max(...groups.map(group => group.lines.length)); index++) {
    space(13)
    for (const group of groups) {
      const entry = group.lines[index]
      if (entry) draw(entry.text, group.x, y, contactSize, entry.font, entry.color)
    }
    y -= 13
  }
  y -= 14
  if (doc.title) {
    space(37)
    flow(formal ? 'Perihal' : 'Pekerjaan', labelSize, regular, muted, 14)
    flow(doc.title, refined ? 14 : register ? 14 : modern && template === 'klasik' ? 18 : 16, bold, ink, refined ? 19 : 21)
    y -= 9
  }

  function tableHead() {
    if (modern && template !== 'klasik') {
      page.drawRectangle({ x: edge, y: y - 8, width: contentWidth, height: 25, color: wash })
      line(y - 8, rule)
    } else if (template === 'kontras' || template === 'bingkai') {
      page.drawRectangle({ x: edge, y: y - 8, width: contentWidth, height: 25, color: template === 'kontras' ? accent : wash })
    } else {
      line(y + 14, template === 'presisi' ? accent : rule)
      line(y - 8)
    }
    const tableInk = !modern && template === 'kontras' ? white : muted
    if (numbered) draw('No.', edge + 8, y, labelSize, bold, tableInk)
    draw('Uraian pekerjaan atau barang', columns.description, y, labelSize, bold, tableInk)
    right('Jumlah', columns.quantity, y, labelSize, bold, tableInk)
    right('Harga satuan', columns.price, y, labelSize, bold, tableInk)
    right('Subtotal', columns.subtotal, y, labelSize, bold, tableInk)
    y -= headerDepth
  }

  if (hasRows && doc.lines.length) {
    let needsHeader = true
    for (const [row, item] of doc.lines.entries()) {
      const quantityWidth = 59
      const descriptionWidth = columns.quantity - columns.description - quantityWidth - 12
      const description = [
        ...wrapPdfText(item.label, descriptionWidth, bold, itemSize).map(text => ({ text, font: bold, color: ink, size: itemSize })),
        ...(item.detail ? wrapPdfText(item.detail, descriptionWidth, regular, detailSize).map(text => ({ text, font: regular, color: muted, size: detailSize })) : []),
      ]
      const quantities = wrapPdfText(item.qty + ' ' + item.unit, quantityWidth, mono, quantitySize)
      const count = Math.max(description.length, quantities.length, 1)
      // A short row stays together. A row taller than one page can continue below a new header.
      const rowHeight = count * rowLeading + rowGap
      const room = y - bottom - (needsHeader ? headerDepth : 0)
      const keepTogether = modern ? 175 : fullTableDepth
      // Long descriptions can use the current sheet, with enough space to introduce the item.
      if (room < (rowHeight <= keepTogether ? rowHeight : rowLeading * (modern ? 3 : 2))) {
        newPage()
        needsHeader = true
      }
      if (needsHeader) { tableHead(); needsHeader = false }
      if (numbered) draw(String(row + 1).padStart(2, '0'), edge + 8, y, 9, mono, muted)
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
        if (quantities[index]) right(quantities[index], columns.quantity, y, quantitySize, mono, muted)
        if (index === 0) {
          right(rupiah(item.price), columns.price, y, modern ? 10 : 9.3, regular, ink, columns.price - columns.quantity - 9)
          right(rupiah(lineTotal(item)), columns.subtotal, y, modern ? 10.5 : 9.5, bold, ink, columns.subtotal - columns.price - 9)
        }
        y -= rowLeading
      }
      line(y + 4)
      y -= rowGap
      if (row === doc.lines.length - 1) y -= 6
    }
  }

  space(settlement ? 90 : receipt ? 72 : 46)
  const amountX = rightEdge - (statement || register ? 246 : 228)
  if (settlement || receipt) {
    draw('Nilai transaksi', amountX + 12, y, 9.5, regular, muted); right(rupiah(money.total), rightEdge - 11, y, 10)
    if (settlement && !settled) {
      draw('Sudah diterima', amountX + 12, y - 18, 9.5, regular, muted)
      right(rupiah(money.paid), rightEdge - 11, y - 18, 10)
    }
    y -= settlement && !settled ? 47 : 29
  }
  const inverse = !modern && template === 'kontras'
  if (modern && (template === 'standar' || template === 'klasik' || register)) {
    line(y + 18, accent, amountX)
    if (register) line(y - 13, accent, amountX)
  } else {
    page.drawRectangle({ x: amountX, y: y - 14, width: rightEdge - amountX, height: 34, color: inverse ? accent : wash })
  }
  draw(amountLabel, amountX + 12, y, 10, bold, inverse ? white : accent)
  right(rupiah(amount), rightEdge - 11, y, modern ? 15 : 13, bold, inverse ? white : ink, 143)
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
  if (settled) {
    const latest = money.history.filter(entry => entry.amount > 0).at(-1)
    const stagingPayment = !doc.issuedAt && doc.paidOnIssue && money.history.reduce((sum, entry) => sum + entry.amount, 0) < money.total
    const date = stagingPayment ? doc.paymentDate || doc.date : latest?.date ?? ''
    const method = stagingPayment ? doc.method : latest?.method ?? ''
    note('Lunas', [date && formatDate(date), method].filter(Boolean).join('  ·  '))
  }
  if (doc.kind === 'receipt' && money.history.length) {
    note('Riwayat pembayaran', money.history.map(entry => [formatDate(entry.date), entry.amount < 0 ? 'Koreksi' : entry.method, rupiah(entry.amount)].join('  ·  ')).join('\n'))
  }
  const bank = documentBank(doc, money)
  if (bank) note(bank.title, bank.holder ? bank.account + '\na.n. ' + bank.holder : bank.account)
  note('Catatan', doc.description)

  if (refined && doc.signoff) {
    const signature = doc.signoff
    const signerWidth = artwork ? (signature.meterai && signature.stampId ? 188 : 164) : 144
    const signoffRight = rightEdge
    const signerX = signoffRight - signerWidth
    const signatureRuleWidth = 112
    const names = [{ name: signature.issuer || company, x: signerX }]
    if (signature.counterparty) names.push({ name: signature.recipient || doc.customer.name, x: edge })
    const signatures = names.map(({ name, x }) => ({ lines: wrapPdfText(name, signerWidth, bold, 10), x }))
    const lines = Math.max(...signatures.map(entry => entry.lines.length))
    space((signature.meterai && !artwork ? 121 : 107) + lines * 13)
    y -= 13
    draw('Hormat kami,', signerX, y, 10, regular, muted)
    if (signature.counterparty) draw('Disetujui oleh,', edge, y, 10, regular, muted)
    const meteraiWidth = artwork ? 66 : 72
    if (signature.meterai) {
      page.drawRectangle({ x: signerX, y: y - 71, width: meteraiWidth, height: 53, borderWidth: .6, borderColor: rule })
      draw('Ruang meterai', signerX + 7, y - 29, 8.5, regular, muted)
    }
    if (artwork) {
      const stamp = workshopMark(state.profile, 'stamp', signature.stampId)
      const inkMark = workshopMark(state.profile, 'signature', signature.signatureId)
      const stampWidth = stamp ? 54 : 0
      const signatureX = signerX + (signature.meterai ? meteraiWidth + 8 : 0)
      if (inkMark) {
        const image = await pdf.embedPng(inkMark.data)
        const available = Math.min(125, signoffRight - signatureX - stampWidth - (stamp ? 8 : 0))
        const fit = Math.min(available / image.width, 43 / image.height)
        page.drawImage(image, {
          x: signatureX + (available - image.width * fit) / 2, y: y - 68 + (43 - image.height * fit) / 2,
          width: image.width * fit, height: image.height * fit,
        })
      }
      if (stamp) {
        const image = await pdf.embedPng(stamp.data)
        const fit = Math.min(stampWidth / image.width, 51 / image.height)
        page.drawImage(image, {
          x: signoffRight - stampWidth + (stampWidth - image.width * fit) / 2, y: y - 70 + (51 - image.height * fit) / 2,
          width: image.width * fit, height: image.height * fit,
        })
      }
    }
    line(y - 72, rule, signerX, signerX + signatureRuleWidth)
    if (signature.counterparty) line(y - 72, rule, edge, edge + signatureRuleWidth)
    for (const { lines: nameLines, x } of signatures) {
      nameLines.forEach((part, index) => draw(part, x, y - 88 - index * 13, 10, bold))
    }
    if (!artwork && signature.meterai) draw('Tanggal: __________________', signerX, y - 91 - lines * 13, 8.5, regular, muted)
  }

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
