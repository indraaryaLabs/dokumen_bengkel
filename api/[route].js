import { makeGateway } from '../shared/vercel-gateway.mjs'
import { makePortfolio } from '../shared/portfolio.mjs'
import { portfolioBlob } from '../shared/portfolio-blob.mjs'

const gateway = makeGateway(process.env)
const portfolio = makePortfolio(portfolioBlob)

export default {
  fetch(request) {
    const url = new URL(request.url)
    const path = url.pathname.split('/').filter(Boolean).at(-1)
    if (process.env.VERCEL_ENV === 'production' && url.hostname.endsWith('.vercel.app') && (process.env.BLOB_STORE_ID || process.env.BLOB_READ_WRITE_TOKEN)) {
      return portfolio(request, path)
    }
    return gateway(request, path)
  },
}
