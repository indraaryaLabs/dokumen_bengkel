import { useEffect, useState } from 'react'
import { Download } from 'lucide-react'
import type { Doc, State } from './model'

export function DraftPdf({ doc, state }: { doc: Doc; state: State }) {
  const [file, setFile] = useState<{ url: string; name: string } | null>(null)
  const [error, setError] = useState(false)

  useEffect(() => {
    let active = true
    let url = ''
    setFile(null)
    setError(false)
    import('./pdf').then(module => module.documentFile(doc, state)).then(pdf => {
      if (!active) return
      url = URL.createObjectURL(pdf)
      setFile({ url, name: pdf.name })
    }).catch(() => { if (active) setError(true) })
    return () => { active = false; if (url) URL.revokeObjectURL(url) }
  }, [doc, state])

  if (error) return <span role="status">PDF draf gagal disiapkan</span>
  return file
    ? <a className="text-button draft-pdf-link" href={file.url} download={file.name} aria-label="Unduh PDF draf A4"><Download size={16} /> PDF draf</a>
    : <span role="status">Menyiapkan PDF…</span>
}
