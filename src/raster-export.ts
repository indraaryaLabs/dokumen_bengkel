/// <reference types="vite/client" />
import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'
import sans from 'pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf?url'
import sansBold from 'pdfjs-dist/standard_fonts/LiberationSans-Bold.ttf?url'
import serif from 'pdfjs-dist/standard_fonts/FoxitSerif.pfb?url'
import serifBold from 'pdfjs-dist/standard_fonts/FoxitSerifBold.pfb?url'
import fixed from 'pdfjs-dist/standard_fonts/FoxitFixed.pfb?url'

GlobalWorkerOptions.workerSrc = workerUrl

const fontUrls: Record<string, string> = {
  'LiberationSans-Regular.ttf': sans,
  'LiberationSans-Bold.ttf': sansBold,
  'FoxitSerif.pfb': serif,
  'FoxitSerifBold.pfb': serifBold,
  'FoxitFixed.pfb': fixed,
}

class PrintFontData {
  async fetch({ filename }: { filename: string }) {
    const url = fontUrls[filename]
    if (!url) throw new Error('Font cetak tidak tersedia.')
    const response = await fetch(url)
    if (!response.ok) throw new Error('Font cetak belum bisa dimuat.')
    return new Uint8Array(await response.arrayBuffer())
  }
}

export async function readPdf(file: File) {
  return getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    BinaryDataFactory: PrintFontData,
    useSystemFonts: false,
    useWorkerFetch: false,
    disableWorkerRendering: true,
  })
}

export async function rasterPage(pdf: PDFDocumentProxy, number: number, format: 'png' | 'jpg', signal?: AbortSignal) {
  const page = await pdf.getPage(number)
  signal?.throwIfAborted()
  const viewport = page.getViewport({ scale: 2.5 })
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(viewport.width)
  canvas.height = Math.ceil(viewport.height)
  const context = canvas.getContext('2d', { alpha: false })
  if (!context) throw new Error('Browser tidak dapat membuat gambar.')
  const type = format === 'png' ? 'image/png' : 'image/jpeg'
  const drawing = page.render({ canvas, canvasContext: context, viewport, background: '#ffffff' })
  const cancel = () => drawing.cancel()
  signal?.addEventListener('abort', cancel, { once: true })
  try {
    await drawing.promise
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob(result => {
      if (result?.type === type) resolve(result)
      else reject(new Error('Gambar belum bisa dibuat dalam format ini.'))
    }, type, .93))
  } finally {
    signal?.removeEventListener('abort', cancel)
    canvas.width = 0
    canvas.height = 0
    page.cleanup()
  }
}

export async function exportPage(pdf: PDFDocumentProxy, number: number, format: 'png' | 'jpg', name: string, signal: AbortSignal) {
  const bytes = await rasterPage(pdf, number, format, signal)
  const base = name.replace(/\.pdf$/i, '')
  return new File([bytes], base + (pdf.numPages > 1 ? '-halaman-' + number : '') + '.' + format, { type: bytes.type })
}
