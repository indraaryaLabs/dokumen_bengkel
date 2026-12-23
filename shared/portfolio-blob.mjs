import { BlobPreconditionFailedError, get, put } from '@vercel/blob'

export const portfolioBlob = {
  async read(path) {
    const result = await get(path, { access: 'private', useCache: false })
    if (!result) return null
    if (result.statusCode !== 200 || !result.stream || !result.blob.etag) throw new Error('Unexpected Blob response')
    return { value: await new Response(result.stream).json(), etag: result.blob.etag }
  },
  async write(path, value, etag) {
    try {
      await put(path, JSON.stringify(value), {
        access: 'private', addRandomSuffix: false, allowOverwrite: Boolean(etag), ifMatch: etag,
        contentType: 'application/json',
      })
      return true
    } catch (error) {
      if (error instanceof BlobPreconditionFailedError || (!etag && error instanceof Error && /already exists/.test(error.message))) return false
      throw error
    }
  },
}
