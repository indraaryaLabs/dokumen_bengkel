import { BlobNotFoundError, BlobPreconditionFailedError, get, head, put } from '@vercel/blob'

export const portfolioBlob = {
  async read(path, forWrite = false) {
    let metadata
    if (forWrite) {
      try { metadata = await head(path) }
      catch (error) { if (error instanceof BlobNotFoundError) return null; throw error }
    }
    const result = await get(metadata?.url ?? path, { access: 'private', useCache: false })
    if (!result) return null
    if (result.statusCode !== 200 || !result.stream) throw new Error('Unexpected Blob response')
    // Conditional puts compare the storage ETag, which head returns without CDN response formatting.
    return { value: await new Response(result.stream).json(), etag: metadata?.etag }
  },
  async write(path, value, etag) {
    try {
      await put(path, JSON.stringify(value), {
        access: 'private', addRandomSuffix: false, allowOverwrite: Boolean(etag), ifMatch: etag,
        contentType: 'application/json', cacheControlMaxAge: 60,
      })
      return true
    } catch (error) {
      if (error instanceof BlobPreconditionFailedError || (!etag && error instanceof Error && /already exists/.test(error.message))) return false
      throw error
    }
  },
}
