import { useState, type KeyboardEvent } from 'react'
import { CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight, Search } from 'lucide-react'
import { formatDate, today } from './model'
import { Dialog } from './ui'

type Option<T extends string> = { value: T; label: string }

export function ChoiceField<T extends string>({ label, value, options, onChange, className = '', compact = false, accessibleLabel }: {
  label: string; value: T; options: readonly Option<T>[]; onChange: (value: T) => void
  className?: string; compact?: boolean; accessibleLabel?: string
}) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const displayed = options.find(option => option.value === value)?.label ?? (value || 'Pilih')
  const visible = options.filter(option => option.label.toLowerCase().includes(search.trim().toLowerCase()))
  function move(event: KeyboardEvent<HTMLDivElement>) {
    const keys = ['ArrowUp', 'ArrowDown', 'Home', 'End']
    if (!keys.includes(event.key)) return
    const buttons = [...event.currentTarget.querySelectorAll('button')]
    const item = buttons.indexOf(event.target as HTMLButtonElement)
    if (item < 0) return
    event.preventDefault()
    const target = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : item + (event.key === 'ArrowUp' ? -1 : 1)
    buttons[target]?.focus()
  }
  return <div className={('field-control ' + className).trim()}>
    {!compact && <span>{label}</span>}
    <button type="button" className="field-trigger" aria-label={(accessibleLabel ?? label) + ', ' + displayed} aria-haspopup="dialog" aria-expanded={open}
      onClick={() => { setSearch(''); setOpen(true) }}><span>{displayed}</span><ChevronDown size={16} aria-hidden="true" /></button>
    {open && <Dialog title={accessibleLabel ?? label} onClose={() => setOpen(false)} className="field-dialog">
      {options.length > 10 && <label className="field-search"><Search size={16} aria-hidden="true" /><input type="search" value={search}
        onChange={event => setSearch(event.target.value)} placeholder="Cari pilihan" aria-label="Cari pilihan" /></label>}
      <div className="field-options" onKeyDown={move}>
        {visible.map(option => <button type="button" className="field-option" key={option.value} aria-pressed={value === option.value}
          onClick={() => { onChange(option.value); setOpen(false) }}><span>{option.label}</span>{value === option.value && <Check size={17} aria-hidden="true" />}</button>)}
        {!visible.length && <p className="muted">Pilihan tidak ditemukan.</p>}
      </div>
    </Dialog>}
  </div>
}

const monthName = new Intl.DateTimeFormat('id-ID', { month: 'long', timeZone: 'UTC' })
const weekdays = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min']
function monthOf(date: string) { return date.slice(0, 7) }
function monthAt(month: string, offset: number) {
  const date = new Date(month + '-01T00:00:00Z')
  date.setUTCMonth(date.getUTCMonth() + offset)
  return date.toISOString().slice(0, 7)
}

export function DateField({ label, value, onChange, min = '2000-01-01', max = '2099-12-31', optional = false }: {
  label: string; value: string; onChange: (date: string) => void; min?: string; max?: string; optional?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [month, setMonth] = useState(() => monthOf(value || today()))
  const [months, setMonths] = useState(false)
  const now = today()
  const first = new Date(month + '-01T00:00:00Z')
  const offset = (first.getUTCDay() + 6) % 7
  const days = new Date(new Date(monthAt(month, 1) + '-01T00:00:00Z').getTime() - 86_400_000).getUTCDate()
  const title = monthName.format(first) + ' ' + month.slice(0, 4)
  const canSelect = (date: string) => date >= min && date <= max
  const canShow = (candidate: string) => candidate >= monthOf(min) && candidate <= monthOf(max)
  const choose = (date: string) => { onChange(date); setOpen(false) }
  const step = months ? 12 : 1
  const year = month.slice(0, 4)
  const nextMonth = monthAt(month, step)
  const previousMonth = monthAt(month, -step)
  const nextYearVisible = (target: string) => target.slice(0, 4) >= min.slice(0, 4) && target.slice(0, 4) <= max.slice(0, 4)

  function moveDay(event: KeyboardEvent<HTMLDivElement>) {
    const offsets: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }
    const increment = offsets[event.key]
    if (!increment || !(event.target instanceof HTMLButtonElement)) return
    const buttons = [...event.currentTarget.querySelectorAll('button')]
    const next = buttons[buttons.indexOf(event.target) + increment]
    if (next && !next.disabled) { event.preventDefault(); next.focus() }
  }

  return <div className="field-control">
    <span>{label}</span>
    <button type="button" className="field-trigger" aria-haspopup="dialog" aria-expanded={open} aria-label={label + ', ' + (value ? formatDate(value) : 'Pilih tanggal')}
      onClick={() => { const date = value || now; setMonth(monthOf(date < min ? min : date > max ? max : date)); setMonths(false); setOpen(true) }}>
      <span>{value ? formatDate(value) : 'Pilih tanggal'}</span><CalendarDays size={16} aria-hidden="true" />
    </button>
    {open && <Dialog title={label} onClose={() => setOpen(false)} className="field-dialog calendar-dialog">
      <div className="calendar-heading">
        <button type="button" className="icon-btn" aria-label={months ? 'Tahun sebelumnya' : 'Bulan sebelumnya'} disabled={!(months ? nextYearVisible(previousMonth) : canShow(previousMonth))} onClick={() => setMonth(previousMonth)}><ChevronLeft size={18} /></button>
        <button type="button" className="button secondary" aria-expanded={months} onClick={() => setMonths(!months)}>{months ? year : title}<ChevronDown size={15} /></button>
        <button type="button" className="icon-btn" aria-label={months ? 'Tahun berikutnya' : 'Bulan berikutnya'} disabled={!(months ? nextYearVisible(nextMonth) : canShow(nextMonth))} onClick={() => setMonth(nextMonth)}><ChevronRight size={18} /></button>
      </div>
      {months ? <div className="calendar-months">
        {Array.from({ length: 12 }, (_, index) => monthAt(year + '-01', index)).map(item =>
          <button type="button" className="calendar-day" key={item} disabled={!canShow(item)} aria-pressed={item === month} onClick={() => { setMonth(item); setMonths(false) }}>
            {monthName.format(new Date(item + '-01T00:00:00Z'))}
          </button>)}
      </div> : <div className="calendar-grid" onKeyDown={moveDay}>
        {weekdays.map(day => <span key={day} className="calendar-weekday">{day}</span>)}
        {Array.from({ length: offset }, (_, index) => <span key={'blank-' + index} />)}
        {Array.from({ length: days }, (_, index) => {
          const day = index + 1
          const date = month + '-' + String(day).padStart(2, '0')
          return <button type="button" className="calendar-day" key={date} disabled={!canSelect(date)} aria-label={formatDate(date)}
            aria-current={date === now ? 'date' : undefined} aria-pressed={date === value} onClick={() => choose(date)}>{day}</button>
        })}
      </div>}
      {(optional || canSelect(now)) && <div className="calendar-footer">
        {optional && <button type="button" className="text-button" disabled={!value} onClick={() => choose('')}>Kosongkan</button>}
        {canSelect(now) && <button type="button" className="button secondary" onClick={() => choose(now)}>Hari ini</button>}
      </div>}
    </Dialog>}
  </div>
}
