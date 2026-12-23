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
  formal: {
    name: 'Surat Resmi', description: 'Kop bengkel, perihal, tabel bernomor, dan blok tanda tangan.',
    ink: '#222222', muted: '#575757', accent: '#242424', rule: '#bababa', fill: '#f2f2f2',
  },
} as const

export type DocumentTemplate = keyof typeof documentTemplates
export const templateChoices = Object.keys(documentTemplates) as DocumentTemplate[]
export const defaultDocumentTemplate: DocumentTemplate = 'formal'

export function normalizeTemplate(value: unknown, fallback: DocumentTemplate = defaultDocumentTemplate): DocumentTemplate {
  return typeof value === 'string' && Object.hasOwn(documentTemplates, value)
    ? value as DocumentTemplate
    : fallback
}

export const currentTemplateVersion = 8

const editionFive = {
  standar: { name: 'Arsip', description: 'Nomor, judul, dan jumlah dalam satu hierarki.', ink: '#172623', muted: '#4c5f57', accent: '#2b5141', rule: '#ccd8d0', fill: '#eef2ee' },
  presisi: { name: 'Lembar Teknik', description: 'Nomor berhuruf mono dan kolom satuan yang tegas.', ink: '#222526', muted: '#525b5d', accent: '#445e62', rule: '#c2ced0', fill: '#eaf0f0' },
  klasik: { name: 'Surat', description: 'Komposisi surat dengan judul serif dan garis halus.', ink: '#2b221b', muted: '#69594a', accent: '#72432c', rule: '#d4c4b3', fill: '#f6eee5' },
  bingkai: { name: 'Register', description: 'Data penerima di kolom samping dengan kop seperti buku kerja.', ink: '#182925', muted: '#52645d', accent: '#2f5144', rule: '#b9cdc2', fill: '#e7efea' },
  kontras: { name: 'Kop Gelap', description: 'Kop arang dan ringkasan pembayaran yang menonjol.', ink: '#201e21', muted: '#5e585e', accent: '#2b292d', rule: '#d2cbd3', fill: '#f0ecf0' },
  formal: documentTemplates.formal,
} as const

export const printEditions = {
  standar: { name: 'Bisnis', description: 'Nama penerbit, nomor, dan total mudah ditemukan.', ink: '#18222b', muted: '#4d5b67', accent: '#263f52', rule: '#c9d1d8', fill: '#eef2f4' },
  presisi: { name: 'Teknik', description: 'Baris bernomor dan ruang untuk spesifikasi pekerjaan.', ink: '#182631', muted: '#465e6d', accent: '#244c61', rule: '#b8c9d2', fill: '#edf3f6' },
  klasik: { name: 'Surat', description: 'Kop formal untuk penawaran dan korespondensi.', ink: '#261e1a', muted: '#5c544d', accent: '#663f31', rule: '#cfc1b8', fill: '#f7f2ed' },
  bingkai: { name: 'Pembukuan', description: 'Rapat, hitam putih, dan mudah dicetak.', ink: '#191919', muted: '#555555', accent: '#292929', rule: '#cccccc', fill: '#f0f0f0' },
  kontras: { name: 'Tagihan', description: 'Nominal dan tenggat langsung terlihat di bagian atas.', ink: '#17283b', muted: '#4d6177', accent: '#254260', rule: '#c7d5e3', fill: '#ecf1f7' },
  formal: documentTemplates.formal,
} as const

export function templateStyle(id: DocumentTemplate, edition: number) {
  if (edition >= 6) return printEditions[id]
  return edition === 5 ? editionFive[id] : documentTemplates[id]
}
