import { useEffect, useState } from 'react'
import { Download } from 'lucide-react'
import { archiveCsv } from './archive-csv'
import type { State } from './model'
import { Dialog, ErrorText } from './ui'

export function ArchiveExport({ state, onClose }: { state: State; onClose: () => void }) {
  const [csv, setCsv] = useState('')
  const [excel, setExcel] = useState('')
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const csvUrl = URL.createObjectURL(new Blob([archiveCsv(state)], { type: 'text/csv;charset=utf-8' }))
    setCsv(csvUrl)
    return () => { window.setTimeout(() => URL.revokeObjectURL(csvUrl), 30_000) }
  }, [state])

  useEffect(() => {
    let active = true
    let excelUrl = ''
    setExcel('')
    setError('')
    import('./archive-xlsx').then(async module => {
      const bytes = await module.archiveXlsx(state)
      if (!active) return
      excelUrl = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
      setExcel(excelUrl)
    }).catch(() => { if (active) setError('File Excel belum bisa disiapkan.') })
    return () => {
      active = false
      if (excelUrl) window.setTimeout(() => URL.revokeObjectURL(excelUrl), 30_000)
    }
  }, [state, attempt])

  return <Dialog title="Ekspor arsip dokumen" onClose={onClose}>
    <p className="muted">Excel menyertakan tabel dengan filter, kolom tanggal, dan nominal Rupiah. CSV tersedia untuk impor data.</p>
    <ErrorText error={error} />
    <div className="dialog-actions">
      {csv && <a className="button secondary" href={csv} download="arsip-bengkel-las-bubut-ilham.csv"><Download size={16} /> Unduh CSV</a>}
      {excel ? <a className="button primary" href={excel} download="arsip-bengkel-las-bubut-ilham.xlsx"><Download size={16} /> Unduh Excel</a>
        : error ? <button className="button primary" onClick={() => setAttempt(value => value + 1)}>Coba lagi</button>
          : <span className="export-preparing" role="status">Menyiapkan Excel…</span>}
    </div>
  </Dialog>
}
