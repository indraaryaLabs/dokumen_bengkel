import { useState, type FormEvent } from 'react'
import { ArrowLeft, Download, Monitor, Moon, Sun } from 'lucide-react'
import { BUSINESS_NAME } from './branding'
import type { Profile } from './model'
import { ErrorText } from './ui'
import type { Theme } from './App'
import type { Commit } from './Workspace'

export function Settings({ profile, commit, theme, onTheme, onBack, onSaved, onBackup, onLogout }: {
  profile: Profile; theme: Theme; commit: Commit; onTheme: (theme: Theme) => void; onBack: () => void; onSaved: () => void; onBackup: () => void; onLogout?: () => void
}) {
  const [data, setData] = useState(() => ({ ...profile, name: BUSINESS_NAME }))
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const patch = (field: keyof Profile, value: string) => setData(current => ({ ...current, [field]: value }))
  async function submit(event: FormEvent) {
    event.preventDefault()
    setSaving(true); setError('')
    try { await commit({ type: 'profile', profile: data }); onSaved() }
    catch (caught) { setError((caught as Error).message) }
    finally { setSaving(false) }
  }
  async function upload(file?: File) {
    if (!file) return
    setError('')
    if (!['image/png', 'image/jpeg'].includes(file.type) || file.size > 90_000) {
      setError('Gunakan logo PNG atau JPEG hingga 90 KB.'); return
    }
    const reader = new FileReader()
    reader.onload = () => patch('logo', String(reader.result))
    reader.onerror = () => setError('Logo tidak dapat dibaca.')
    reader.readAsDataURL(file)
  }
  return <main className="content settings-page">
    <button className="back" onClick={onBack}><ArrowLeft size={16} /> Dokumen</button>
    <div className="page-heading"><div><h1>Pengaturan</h1><p className="muted">Informasi penerbit dokumen dan tampilan ruang kerja.</p></div></div>
    <form className="settings-form" onSubmit={submit}>
      <section className="panel"><h2>Penerbit dokumen</h2>
        <div className="field-grid">
          <label>Nama penerbit<input value={BUSINESS_NAME} readOnly /></label>
          <label>Nomor WhatsApp<input type="tel" inputMode="tel" value={data.phone} onChange={e => patch('phone', e.target.value)} maxLength={35} /></label>
          <label className="full">Alamat<textarea rows={2} value={data.address} onChange={e => patch('address', e.target.value)} maxLength={400} /></label>
          <div className="full logo-field">{data.logo && <img src={data.logo} alt="Logo bengkel" />}
            <label>Logo <small className="optional">Opsional</small><input type="file" accept="image/png,image/jpeg" onChange={e => void upload(e.target.files?.[0])} /></label>
            {data.logo && <button className="button secondary small" type="button" onClick={() => patch('logo', '')}>Hapus</button>}
          </div>
        </div>
      </section>
      <section className="panel"><h2>Rekening pembayaran</h2>
        <div className="field-grid">
          <label>Bank<input value={data.bank} onChange={e => patch('bank', e.target.value)} maxLength={100} /></label>
          <label>Nomor rekening<input inputMode="numeric" value={data.account} onChange={e => patch('account', e.target.value)} maxLength={50} /></label>
          <label className="full">Nama pemilik rekening<input value={data.accountName} onChange={e => patch('accountName', e.target.value)} maxLength={100} /></label>
        </div>
      </section>
      <section className="panel"><h2>Tampilan</h2>
        <div className="theme-picker">{([{ id: 'system', name: 'Sistem', Icon: Monitor }, { id: 'light', name: 'Terang', Icon: Sun }, { id: 'dark', name: 'Gelap', Icon: Moon }] as const).map(({ id, name, Icon }) =>
          <button type="button" key={id} aria-pressed={theme === id} className={'theme-option ' + (theme === id ? 'selected' : '')} onClick={() => onTheme(id)}><Icon size={18} />{name}</button>)}</div>
      </section>
      <section className="panel"><h2>Cadangan data</h2><p className="muted">Simpan profil, dokumen, dan riwayat pembayaran dalam satu file JSON.</p>
        <button type="button" className="button secondary backup-button" onClick={onBackup}><Download size={16} /> Unduh cadangan</button>
      </section>
      <ErrorText error={error} /><button className="button primary settings-save" disabled={saving}>{saving ? 'Menyimpan…' : 'Simpan pengaturan'}</button>
    </form>
    {onLogout && <section className="panel"><h2>Akun</h2><button type="button" className="button secondary" onClick={onLogout}>Keluar dari akun</button></section>}
  </main>
}
