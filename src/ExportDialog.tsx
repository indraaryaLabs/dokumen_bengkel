import { useEffect, useRef, useState } from 'react'
import { Download, FileText, Image, Share2 } from 'lucide-react'
import type { PDFDocumentLoadingTask } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { Dialog, ErrorText } from './ui'
import { ChoiceField } from './Fields'

type Format = 'pdf' | 'png' | 'jpg'
const formats = [
  { id: 'pdf', label: 'PDF', description: 'Seluruh halaman A4', icon: FileText },
  { id: 'png', label: 'PNG', description: 'Gambar tajam', icon: Image },
  { id: 'jpg', label: 'JPG', description: 'File ringan untuk chat', icon: Image },
] as const

export function ExportDialog({ source, onClose }: { source: File; onClose: () => void }) {
  const [format, setFormat] = useState<Format>('pdf')
  const [page, setPage] = useState(1)
  const [pages, setPages] = useState(0)
  const [prepared, setPrepared] = useState<{ url: string; file: File; format: Format; page: number; source: File } | null>(null)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const pdf = useRef<Promise<PDFDocumentLoadingTask> | null>(null)
  const asset = prepared?.format === format && prepared.page === page && prepared.source === source ? prepared : null

  useEffect(() => () => {
    void pdf.current?.then(task => task.destroy()).catch(() => undefined)
    pdf.current = null
  }, [source])
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    let url = ''
    setPrepared(null)
    setError('')
    async function prepare() {
      let file = source
      if (format !== 'pdf') {
        const render = await import('./raster-export')
        if (signal.aborted) return
        pdf.current ??= render.readPdf(source).catch(error => { pdf.current = null; throw error })
        const document = await (await pdf.current).promise.catch(caught => { pdf.current = null; throw caught })
        if (signal.aborted) return
        setPages(document.numPages)
        file = await render.exportPage(document, page, format, source.name, signal)
      }
      if (signal.aborted) return
      url = URL.createObjectURL(file)
      setPrepared({ url, file, format, page, source })
    }
    void prepare().catch(() => { if (!signal.aborted) setError('File belum bisa disiapkan.') })
    return () => { controller.abort(); if (url) window.setTimeout(() => URL.revokeObjectURL(url), 30_000) }
  }, [format, page, source, attempt])

  async function share() {
    if (!asset) return
    try { await navigator.share({ files: [asset.file], title: asset.file.name }) }
    catch (caught) { if ((caught as Error).name !== 'AbortError') setError('File dapat disimpan lewat tombol Unduh.') }
  }

  return <Dialog title="Ekspor dokumen" onClose={onClose} className="export-dialog">
    <div className="export-choices" role="group" aria-label="Format ekspor">
      {formats.map(({ id, label, description, icon: Icon }) =>
        <button key={id} type="button" aria-pressed={id === format} onClick={() => { if (id !== format) { setFormat(id); setPage(1); setError('') } }}>
          <Icon size={18} aria-hidden="true" /><strong>{label}</strong><small>{description}</small>
        </button>)}
    </div>
    <div className="export-scope">
      {format === 'pdf' ? <span>PDF berisi semua halaman.</span>
        : pages > 1 ? <ChoiceField label="Halaman gambar" value={String(page)} onChange={value => { setError(''); setPage(Number(value)) }}
          options={Array.from({ length: pages }, (_, index) => ({ value: String(index + 1), label: (index + 1) + ' dari ' + pages }))} /> : <span>A4 · 1 gambar per halaman</span>}
    </div>
    <ErrorText error={error} />
    <div className="dialog-actions">
      {asset && navigator.canShare?.({ files: [asset.file] }) && <button className="button secondary" onClick={share}><Share2 size={16} /> Bagikan</button>}
      {asset ? <a className="button primary" href={asset.url} download={asset.file.name}><Download size={16} /> Unduh {format.toUpperCase()}</a>
        : error ? <button className="button primary" onClick={() => setAttempt(value => value + 1)}>Coba lagi</button>
          : <span className="export-preparing" role="status">Menyiapkan {format.toUpperCase()}…</span>}
    </div>
  </Dialog>
}
