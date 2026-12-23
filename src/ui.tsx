import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ClipboardList, FileCheck2, FileClock, FileSpreadsheet, ReceiptText, X, ChevronRight } from 'lucide-react'
import { BUSINESS_NAME } from './branding'
import { motionAllowed } from './motion'
import { documentKinds, type Kind, type State, type Doc, statusFor } from './model'

export const kindIcons = { estimate: ClipboardList, invoice: FileSpreadsheet, note: ReceiptText, balance: FileClock, receipt: FileCheck2 }
export function KindIcon({ kind, size = 18 }: { kind: Kind; size?: number }) {
  const Icon = kindIcons[kind]
  return <Icon size={size} strokeWidth={1.75} aria-hidden="true" />
}
export function Brand({ name = BUSINESS_NAME, inverse = false }: { name?: string; inverse?: boolean }) {
  return <span className={'brand' + (inverse ? ' inverse' : '')}>
    <span className="brand-mark" aria-hidden="true"><i /><i /><i /></span>
    <span className="brand-name">{name}</span>
  </span>
}
export function Dialog({ title, children, onClose, className = '', dismissible = true, fitKeyboard = false }: {
  title: string; children: ReactNode | ((dismiss: () => void) => ReactNode); onClose: () => void; className?: string; dismissible?: boolean; fitKeyboard?: boolean
}) {
  const node = useRef<HTMLDialogElement | null>(null)
  const timer = useRef<number | undefined>(undefined)
  const dragStart = useRef<number | null>(null)
  const [leaving, setLeaving] = useState(false)
  useEffect(() => {
    const dialog = node.current
    dialog?.showModal()
    return () => { window.clearTimeout(timer.current); dialog?.close() }
  }, [])
  useEffect(() => {
    const dialog = node.current
    const viewport = window.visualViewport
    if (!fitKeyboard || !dialog || !viewport) return
    function fit() {
      if (!viewport || !dialog) return
      const inset = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop)
      const keyboard = Math.abs(viewport.scale - 1) < .02 && inset > 90
      dialog.toggleAttribute('data-keyboard', keyboard)
      dialog.style.setProperty('--sheet-keyboard-inset', keyboard ? `${inset}px` : '0px')
    }
    fit()
    viewport.addEventListener('resize', fit)
    viewport.addEventListener('scroll', fit)
    return () => { viewport.removeEventListener('resize', fit); viewport.removeEventListener('scroll', fit) }
  }, [fitKeyboard])
  function dismiss() {
    if (leaving || !dismissible) return
    if (!motionAllowed()) { onClose(); return }
    setLeaving(true)
    timer.current = window.setTimeout(() => {
      setLeaving(false)
      onClose()
    }, 320)
  }
  return <dialog ref={node} aria-label={title} className={'dialog ' + className} data-leaving={leaving || undefined}
    onCancel={event => { event.preventDefault(); dismiss() }}
    onClick={event => { if (event.target === event.currentTarget) dismiss() }}>
    {dismissible && <button type="button" className="sheet-grip" aria-label="Tutup panel" tabIndex={-1}
      onClick={dismiss}
      onPointerDown={event => { dragStart.current = event.clientY; event.currentTarget.setPointerCapture(event.pointerId) }}
      onPointerUp={event => {
        if (dragStart.current !== null && event.clientY - dragStart.current > 45) dismiss()
        dragStart.current = null
      }} onPointerCancel={() => { dragStart.current = null }}><span /></button>}
    <div className="dialog-inner">
      <div className="dialog-head"><h2>{title}</h2>{dismissible && <button type="button" aria-label="Tutup" className="icon-btn" onClick={dismiss}><X size={20} /></button>}</div>
      {typeof children === 'function' ? children(dismiss) : children}
    </div>
  </dialog>
}
export function Status({ doc, state }: { doc: Doc; state: State }) {
  const status = statusFor(doc, state)
  const tone = status === 'Lunas' ? 'positive' : status === 'Lewat tempo' || status === 'Dikoreksi' ? 'critical' : status === 'Sebagian dibayar' || status === 'Belum lunas' ? 'pending' : status === 'Terbit' ? 'info' : 'neutral'
  return <span className={'status ' + tone}><i aria-hidden="true" />{status}</span>
}
export function ErrorText({ error }: { error: string }) {
  return error ? <p role="alert" className="error">{error}</p> : null
}
export function DocChooser({ onChoose, onClose }: { onChoose: (kind: Kind) => void; onClose: () => void }) {
  return <Dialog title="Dokumen baru" onClose={onClose} className="chooser">
    <div className="choices">{(Object.keys(documentKinds) as Kind[]).map(kind => <button key={kind} className="choice" onClick={() => onChoose(kind)}>
      <span className="file-icon"><KindIcon kind={kind} /></span>
      <span><strong>{documentKinds[kind].label}</strong><small>{documentKinds[kind].description}</small></span><ChevronRight size={16} className="choice-arrow" />
    </button>)}</div>
  </Dialog>
}
