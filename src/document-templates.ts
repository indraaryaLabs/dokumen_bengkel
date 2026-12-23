export const documentTemplates = {
  standar: {
    name: 'Standar', description: 'Garis tipis dan ruang putih untuk dokumen harian.',
    ink: '#1e2830', muted: '#53636e', accent: '#365467', rule: '#d7e0e5', fill: '#edf2f5',
  },
  presisi: {
    name: 'Presisi', description: 'Aksen tembaga dan kisi rapi untuk spesifikasi teknis.',
    ink: '#272522', muted: '#61564e', accent: '#864c35', rule: '#ded2c7', fill: '#f5ede6',
  },
  klasik: {
    name: 'Klasik', description: 'Judul serif di tengah untuk penawaran formal.',
    ink: '#2c2925', muted: '#645a4e', accent: '#684c35', rule: '#d6cabe', fill: '#f4eee5',
  },
  bingkai: {
    name: 'Bingkai', description: 'Panel hijau gelap yang menata data pelanggan dan tanggal.',
    ink: '#20312b', muted: '#4c6459', accent: '#2e5948', rule: '#cad9d1', fill: '#e9f1ec',
  },
  kontras: {
    name: 'Kontras', description: 'Kop biru malam dan jumlah tagihan yang tegas.',
    ink: '#1b263d', muted: '#4e5f79', accent: '#223657', rule: '#d4dfed', fill: '#edf2f9',
  },
} as const

export type DocumentTemplate = keyof typeof documentTemplates
export const templateChoices = Object.keys(documentTemplates) as DocumentTemplate[]
export const defaultDocumentTemplate: DocumentTemplate = 'standar'

export function normalizeTemplate(value: unknown): DocumentTemplate {
  return typeof value === 'string' && Object.hasOwn(documentTemplates, value)
    ? value as DocumentTemplate
    : defaultDocumentTemplate
}
