import { createServer } from 'node:http'
import worker from '../dist/server/index.js'
import { localDatabase } from './local-database.mjs'

const DB = await localDatabase()
const portIndex = process.argv.indexOf('--port')
const port = portIndex >= 0 ? Number(process.argv[portIndex + 1]) : Number(process.env.PORT ?? 5173)
createServer(async (req, res) => {
  try {
    const headers = new Headers(req.headers)
    // The preview adapter simulates Sites identity locally; the deployed Worker never sets identity headers.
    headers.set('oai-authenticated-user-id', 'local-preview')
    headers.set('oai-authenticated-user-email', 'owner@sites.test')
    const desiredOrigin = headers.get('origin')
    const target = desiredOrigin && new URL(desiredOrigin).host === headers.get('host') ? desiredOrigin : 'http://' + (req.headers.host ?? 'localhost')
    const body = []
    for await (const chunk of req) body.push(chunk)
    const input = new Request(new URL(req.url, target), { headers, method: req.method, body: body.length ? Buffer.concat(body) : undefined })
    const output = await worker.fetch(input, { DB })
    res.writeHead(output.status, Object.fromEntries(output.headers))
    res.end(Buffer.from(await output.arrayBuffer()))
  } catch (error) {
    console.error(error)
    res.writeHead(500)
    res.end('Preview error')
  }
}).listen(port, '0.0.0.0', () => console.log('Listening at http://localhost:' + port))
