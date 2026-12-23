/// <reference types="vite/client" />
import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'

GlobalWorkerOptions.workerSrc = workerUrl

export async function readPdf(file: File) {
  return getDocument({ data: new Uint8Array(await file.arrayBuffer()), useSystemFonts: true })
}

export async function exportPage(pdf: PDFDocumentProxy, number: number, format: 'png' | 'jpg', name: string) {
  const page = await pdf.getPage(number)
  const viewport = page.getViewport({ scale: 2 })
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(viewport.width)
  canvas.height = Math.ceil(viewport.height)
  const context = canvas.getContext('2d', { alpha: false })
  if (!context) throw new Error('Browser tidak dapat membuat gambar.')
  const type = format === 'png' ? 'image/png' : 'image/jpeg'
  try {
    await page.render({ canvas, canvasContext: context, viewport, background: '#ffffff' }).promise
    const bytes = await new Promise<Blob>((resolve, reject) => canvas.toBlob(result => {
      if (result?.type === type) resolve(result)
      else reject(new Error('Gambar belum bisa dibuat dalam format ini.'))
    }, type, .93))
    return new File([bytes], name.replace(/\.pdf$/i, '') + (pdf.numPages > 1 ? '-halaman-' + number : '') + '.' + format, { type })
  } finally {
    canvas.width = 0
    canvas.height = 0
    page.cleanup()
  }
}
