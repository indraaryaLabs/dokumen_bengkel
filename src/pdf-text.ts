import type { PDFFont } from 'pdf-lib'

export function pdfText(value: string, font: PDFFont) {
  const clean = value.normalize('NFC').replace(/\r\n?/g, '\n').replace(/\t/g, ' ')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\u200B\uFEFF]/g, '')
  return Array.from(clean, character => {
    if (character === '\n') return character
    try { font.encodeText(character); return character }
    catch {
      return ({ '⌀': 'Ø', '−': '-', 'μ': 'µ', '→': '>' } as Record<string, string>)[character]
        ?? (character.normalize('NFKD').replace(/[^\x20-\x7E]/g, '') || '?')
    }
  }).join('')
}

export function wrapPdfText(value: string, width: number, font: PDFFont, size: number) {
  const lines: string[] = []
  const fits = (text: string) => font.widthOfTextAtSize(text, size) <= width
  for (const paragraph of pdfText(value, font).split('\n')) {
    let line = ''
    for (const word of paragraph.trim().split(/\s+/)) {
      const combined = line ? line + ' ' + word : word
      if (fits(combined)) { line = combined; continue }
      if (line) lines.push(line)
      line = ''
      for (const character of word) {
        if (line && !fits(line + character)) { lines.push(line); line = '' }
        line += character
      }
    }
    lines.push(line)
  }
  return lines
}
