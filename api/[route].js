import { makeGateway } from '../shared/vercel-gateway.mjs'
import { portfolio } from '../shared/portfolio.generated.mjs'

const gateway = makeGateway(process.env)

export default {
  fetch(request) {
    const url = new URL(request.url)
    const path = url.pathname.split('/').filter(Boolean).at(-1)
    const portfolioHost = url.hostname === 'bengkel.satuarah.click' || url.hostname.endsWith('.vercel.app')
    if (process.env.VERCEL_ENV === 'production' && portfolioHost && (process.env.BLOB_STORE_ID || process.env.BLOB_READ_WRITE_TOKEN)) {
      return portfolio(request, path)
    }
    return gateway(request, path)
  },
}
