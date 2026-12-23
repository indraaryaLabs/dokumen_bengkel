import { useMemo, useState } from 'react'
import { Check } from 'lucide-react'
import { PrintPreview, usePrintDocument } from './PrintPreview'
import { defaultSignoff, type Doc, type State } from './model'
import { printEditions, templateChoices, type DocumentTemplate } from './document-templates'
import { Dialog, ErrorText } from './ui'

export function TemplatePicker({ current, apply, close, doc, state }: {
  current: DocumentTemplate; apply: (id: DocumentTemplate) => void; close: () => void; doc: Doc; state: State
}) {
  const [selected, setSelected] = useState(current)
  const draft = useMemo(() => ({
    ...doc, template: selected,
    signoff: doc.signoff ?? (selected === 'formal' && current !== 'formal' ? defaultSignoff : undefined),
  }), [doc, selected, current])
  const print = usePrintDocument(draft, state)
  return <Dialog title="Pilih template dokumen" onClose={close} className="template-dialog">
    <div className="template-studio">
      <fieldset className="template-options">
        <legend className="sr-only">Template dokumen</legend>
        {templateChoices.map(id => {
          const option = printEditions[id]
          return <label key={id} className="template-option" data-selected={id === selected || undefined}>
            <input type="radio" name="document-template" value={id} checked={id === selected} onChange={() => setSelected(id)} />
            <span className="template-option-label"><strong>{option.name}</strong>{id === selected && <Check size={16} aria-hidden="true" />}</span>
            <small>{option.description}</small>
          </label>
        })}
      </fieldset>
      <div className="template-preview" aria-label="Pratinjau template">
        {print.error ? <div className="print-error"><ErrorText error={print.error} /><button type="button" className="text-button" onClick={print.retry}>Coba lagi</button></div>
          : <PrintPreview doc={draft} state={state} file={print.file} showReading={false} />}
      </div>
    </div>
    <div className="template-footer">
      <button type="button" className="button secondary" onClick={close}>Batal</button>
      <button type="button" className="button primary" onClick={() => apply(selected)}>Gunakan {printEditions[selected].name}</button>
    </div>
  </Dialog>
}
