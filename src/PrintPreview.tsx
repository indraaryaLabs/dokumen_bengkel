import { useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight, Minus, Plus } from 'lucide-react'
import type { PDFDocumentLoadingTask } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { DocumentPaper } from './DocumentPaper'
import { paperTitle, type Doc, type State } from './model'
import { ErrorText } from './ui'

export function usePrintDocument(doc: Doc, state: State, enabled = true) {
  const [result, setResult] = useState<{ doc: Doc; context: object; file?: File; error?: string }>()
  const [attempt, setAttempt] = useState(0)
  const context = doc.snapshot ?? state
  useEffect(() => {
    if (!enabled) return
    let active = true
    import('./pdf').then(module => module.documentFile(doc, state)).then(
      file => { if (active) setResult({ doc, context, file }) },
      () => { if (active) setResult({ doc, context, error: 'Dokumen belum bisa disiapkan.' }) },
    )
    return () => { active = false }
  }, [doc, context, enabled, attempt])
  const current = result?.doc === doc && result.context === context ? result : undefined
  return { ...current, retry: () => { setResult(undefined); setAttempt(value => value + 1) } }
}

export function PrintPreview({ doc, state, file, showReading = true }: { doc: Doc; state: State; file?: File; showReading?: boolean }) {
  const [loader, setLoader] = useState<{ file: File; task: PDFDocumentLoadingTask; pages: number }>()
  const active = loader?.file === file ? loader : undefined
  const [page, setPage] = useState(1)
  const [zoom, setZoom] = useState(false)
  const [image, setImage] = useState<{ file: File; page: number; url: string }>()
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const source = image?.file === file && image?.page === page ? image.url : ''

  useEffect(() => {
    if (!file) return
    let current = true
    let task: PDFDocumentLoadingTask | undefined
    setPage(1)
    setError('')
    import('./raster-export').then(module => module.readPdf(file)).then(async loading => {
      if (!current) { await loading.destroy(); return }
      task = loading
      const document = await task.promise
      if (current) setLoader({ file, task, pages: document.numPages })
    }).catch(() => { if (current) setError('Pratinjau A4 belum bisa dimuat.') })
    return () => { current = false; void task?.destroy().catch(() => undefined) }
  }, [file, attempt])

  useEffect(() => {
    if (!active || page > active.pages) return
    const controller = new AbortController()
    let url = ''
    import('./raster-export').then(async module => module.rasterPage(await active.task.promise, page, 'png', controller.signal))
      .then(blob => {
        if (controller.signal.aborted) return
        url = URL.createObjectURL(blob)
        setImage({ file: active.file, page, url })
      }).catch(() => {
        if (!controller.signal.aborted) setError('Halaman ini belum bisa ditampilkan.')
      })
    return () => { controller.abort(); if (url) URL.revokeObjectURL(url) }
  }, [active, page])

  const title = paperTitle(doc)
  const pages = active?.pages ?? 1
  return <section className="print-preview" aria-label={'Pratinjau A4 ' + title}>
    <div className="print-toolbar">
      <div className="print-pager" aria-label="Halaman pratinjau">
        <button type="button" className="icon-btn" aria-label="Halaman sebelumnya" disabled={page <= 1} onClick={() => { setError(''); setPage(page - 1) }}><ChevronLeft size={18} /></button>
        <span className="ref">Hal. {page} / {pages}</span>
        <button type="button" className="icon-btn" aria-label="Halaman berikutnya" disabled={page >= pages} onClick={() => { setError(''); setPage(page + 1) }}><ChevronRight size={18} /></button>
      </div>
      <button type="button" className="text-button" aria-pressed={zoom} onClick={() => setZoom(!zoom)}>
        {zoom ? <Minus size={16} /> : <Plus size={16} />}{zoom ? 'Pas layar' : 'Perbesar'}
      </button>
    </div>
    <div className="print-viewport" data-zoom={zoom || undefined} tabIndex={zoom ? 0 : undefined} aria-label={zoom ? 'Halaman diperbesar, geser untuk membaca' : undefined}>
      <div className="print-sheet" aria-busy={!source && !error}>
        {source ? <img alt={title + ' · halaman ' + page + ' dari ' + pages} src={source} />
          : <div className="print-message">
            {error ? <><ErrorText error={error} /><button type="button" className="button secondary" onClick={() => { setError(''); setLoader(undefined); setAttempt(value => value + 1) }}>Coba lagi</button></>
              : <span role="status">{file ? 'Memuat halaman…' : 'Menyiapkan dokumen…'}</span>}
          </div>}
      </div>
    </div>
    {showReading && <details className="print-reading">
      <summary>Isi dokumen <span>· tampilan baca</span></summary>
      <DocumentPaper doc={doc} state={state} />
    </details>}
  </section>
}
