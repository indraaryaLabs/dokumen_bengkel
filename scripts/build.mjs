import { readFile, readdir, mkdir, writeFile, cp, rm, unlink } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { build } from 'esbuild'

const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
}
const assets = {}
async function collect(path, prefix = '') {
  for (const entry of await readdir(path, { withFileTypes: true })) {
    const input = join(path, entry.name)
    const key = prefix + '/' + entry.name
    if (entry.isDirectory()) await collect(input, key)
    else assets[key] = [types[extname(entry.name)] ?? 'application/octet-stream', (await readFile(input)).toString('base64')]
  }
}
await collect('build-client')
await rm('dist', { recursive: true, force: true })
await mkdir('dist/server', { recursive: true })
await mkdir('dist/.openai', { recursive: true })
await writeFile('worker/assets.generated.ts', 'export const assets: Record<string, [string, string]> = ' + JSON.stringify(assets))
try {
  await build({ entryPoints: ['worker/index.ts'], bundle: true, format: 'esm', platform: 'neutral', target: 'es2022', outfile: 'dist/server/index.js', minify: true })
  await cp('.openai/hosting.json', 'dist/.openai/hosting.json').catch(error => {
    if (error.code !== 'ENOENT') throw error
  })
  await cp('drizzle', 'dist/drizzle', { recursive: true })
} finally {
  await unlink('worker/assets.generated.ts')
}
