import { Check } from 'lucide-react'
import { paperColors } from './DocumentPaper'
import { documentTemplates, templateChoices, type DocumentTemplate } from './document-templates'
import { Dialog } from './ui'

export function TemplatePicker({ current, apply, close }: {
  current: DocumentTemplate; apply: (id: DocumentTemplate) => void; close: () => void
}) {
  return <Dialog title="Pilih template dokumen" onClose={close} className="template-dialog">
    <div className="template-choices" role="group" aria-label="Template dokumen">
      {templateChoices.map(id => {
        const option = documentTemplates[id]
        return <button type="button" key={id} className="template-option" aria-pressed={id === current} onClick={() => apply(id)}>
          <span className="template-mini" data-mini={id} style={paperColors(id)} aria-hidden="true">
            <span className="template-mini-head"><b>ILHAM</b><strong>Invoice</strong></span>
            <span className="template-mini-details"><i /><i /></span>
            <span className="template-mini-table"><i /><i /><i /></span>
            <span className="template-mini-total" />
          </span>
          <span className="template-option-label"><strong>{option.name}</strong>{id === current && <Check size={16} aria-hidden="true" />}</span>
          <small>{option.description}</small>
        </button>
      })}
    </div>
  </Dialog>
}
