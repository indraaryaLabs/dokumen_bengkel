import { useEffect, useState } from 'react'
import { ExportDialog } from './ExportDialog'
import { Download } from 'lucide-react'
import type { Doc, State } from './model'

export function DraftExport({ doc, state }: { doc: Doc; state: State }) {
  const [file, setFile] = useState<File | null>(null)
  const [error, setError] = useState(false)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    let active = true
    setFile(null)
    setError(false)
    import('./pdf').then(module => module.documentFile(doc, state))
      .then(pdf => { if (active) setFile(pdf) })
      .catch(() => { if (active) setError(true) })
    return () => { active = false }
  }, [doc, state])

  return <>
    <button type="button" className="text-button draft-pdf-link" disabled={!file} onClick={() => setOpen(true)}>
      <Download size={16} /> {error ? 'Draf tidak tersedia' : 'Ekspor draf'}
    </button>
    {open && file && <ExportDialog source={file} onClose={() => setOpen(false)} />}
  </>
}
