export const maxArtworkLength = 48_000
export const maxArtworkEdge = 560

export function isWorkshopPng(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > maxArtworkLength) return false
  const match = /^data:image\/png;base64,([A-Za-z0-9+/]+={0,2})$/.exec(value)
  if (!match) return false
  try {
    const bytes = Uint8Array.from(atob(match[1]), character => character.charCodeAt(0))
    const data = new DataView(bytes.buffer)
    if (bytes.length < 45 || data.getUint32(0) !== 0x89504e47 || data.getUint32(4) !== 0x0d0a1a0a ||
      data.getUint32(8) !== 13 || data.getUint32(12) !== 0x49484452 ||
      data.getUint32(bytes.length - 8) !== 0x49454e44) return false
    const width = data.getUint32(16), height = data.getUint32(20)
    return width > 0 && width <= maxArtworkEdge && height > 0 && height <= maxArtworkEdge
  } catch {
    return false
  }
}
