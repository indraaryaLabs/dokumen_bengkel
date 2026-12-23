import { maxArtworkEdge, maxArtworkLength } from './workshop-artwork'

export async function prepareWorkshopImage(file: File) {
  if (!['image/png', 'image/jpeg'].includes(file.type) && (file.type || !/\.(png|jpe?g)$/i.test(file.name))) {
    throw new Error('Pilih gambar PNG atau JPG.')
  }
  if (file.size > 15 * 1024 * 1024) throw new Error('Ukuran gambar melebihi 15 MB.')
  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = url
    try { await image.decode() } catch { throw new Error('Gambar rusak atau tidak dapat dibuka.') }
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('2d')
    if (!context || !image.naturalWidth || !image.naturalHeight) throw new Error('Gambar tidak dapat diproses.')
    let scale = Math.min(1, maxArtworkEdge / Math.max(image.naturalWidth, image.naturalHeight))
    for (let attempt = 0; attempt < 10; attempt += 1) {
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
      context.drawImage(image, 0, 0, canvas.width, canvas.height)
      const data = canvas.toDataURL('image/png')
      if (data.length <= maxArtworkLength) return data
      scale *= .8
    }
    throw new Error('Gunakan gambar tanda tangan atau stempel dengan latar sederhana.')
  } finally { URL.revokeObjectURL(url) }
}
