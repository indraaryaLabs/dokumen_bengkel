import { Check } from 'lucide-react'
import { DocumentPaper } from './DocumentPaper'
import { cleanState, newDocument } from './model'
import { printEditions, templateChoices, type DocumentTemplate } from './document-templates'
import { Dialog } from './ui'

const sample = newDocument('invoice')
sample.title = 'Fabrikasi dudukan pompa'
sample.customer.name = 'PT Contoh Teknik'
sample.lines[0] = { ...sample.lines[0], label: 'Dudukan baja', detail: 'Pelat 8 mm, las dan pemeriksaan dimensi', qty: '2', price: 425_000 }
sample.date = '2026-12-23'
const sampleState = cleanState()

export function TemplatePicker({ current, apply, close }: {
  current: DocumentTemplate; apply: (id: DocumentTemplate) => void; close: () => void
}) {
  return <Dialog title="Pilih template dokumen" onClose={close} className="template-dialog">
    <div className="template-choices" role="group" aria-label="Template dokumen">
      {templateChoices.map(id => {
        const option = printEditions[id]
        return <button type="button" key={id} className="template-option" aria-pressed={id === current} onClick={() => apply(id)}>
          <div className="template-mini" aria-hidden="true"><div className="template-sample">
            <DocumentPaper doc={{ ...sample, template: id }} state={sampleState} />
          </div></div>
          <span className="template-option-label"><strong>{option.name}</strong>{id === current && <Check size={16} aria-hidden="true" />}</span>
          <small>{option.description}</small>
        </button>
      })}
    </div>
  </Dialog>
}
