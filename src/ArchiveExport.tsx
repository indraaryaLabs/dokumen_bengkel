import { useEffect, useState } from 'react'
import { Download } from 'lucide-react'
import { archiveCsv } from './archive-csv'
import type { State } from './model'
import { Dialog, ErrorText } from './ui'

export function ArchiveExport({ state, onClose }: { state: State; onClose: () => void }) {
  const [csv, setCsv] = useState('')
  const [csvLocal, setCsvLocal] = useState('')
  const [excel, setExcel] = useState('')
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const csvUrl = URL.createObjectURL(new Blob([archiveCsv(state)], { type: 'text/csv;charset=utf-8' }))
    const localUrl = URL.createObjectURL(new Blob([archiveCsv(state, ';')], { type: 'text/csv;charset=utf-8' }))
    setCsv(csvUrl)
    setCsvLocal(localUrl)
    return () => { window.setTimeout(() => { URL.revokeObjectURL(csvUrl); URL.revokeObjectURL(localUrl) }, 30_000) }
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
    <ErrorText error={error} />
    <div className="choices">
      {excel ? <a className="choice" href={excel} download="arsip-bengkel-las-bubut-ilham.xlsx"><Download size={17} /><span><strong>Excel</strong><small>Ringkasan dan tabel siap difilter atau dicetak.</small></span></a>
        : error ? <button className="choice" onClick={() => setAttempt(value => value + 1)}>Coba siapkan Excel lagi</button>
          : <span className="export-preparing" role="status">Menyiapkan Excel…</span>}
      {csv && <a className="choice" href={csv} download="arsip-bengkel-las-bubut-ilham.csv"><Download size={17} /><span><strong>CSV standar</strong><small>Pemisah koma. Untuk impor ke spreadsheet atau aplikasi lain.</small></span></a>}
      {csvLocal && <a className="choice" href={csvLocal} download="arsip-bengkel-las-bubut-ilham-titik-koma.csv"><Download size={17} /><span><strong>CSV titik koma</strong><small>Untuk Excel dengan pemisah regional titik koma.</small></span></a>}
    </div>
  </Dialog>
}
