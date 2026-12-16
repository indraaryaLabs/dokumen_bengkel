import { makeGateway } from '../shared/vercel-gateway.mjs'

const gateway = makeGateway(process.env)

export default {
  fetch(request) {
    const path = new URL(request.url).pathname.split('/').filter(Boolean).at(-1)
    return gateway(request, path)
  },
}
