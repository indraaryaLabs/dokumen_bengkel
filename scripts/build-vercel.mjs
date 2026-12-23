import { build as bundle } from 'esbuild'
import { build as buildClient } from 'vite'

await buildClient({ mode: process.env.VERCEL_ENV === 'preview' ? 'vercel-demo' : 'production' })

// Bundle model.ts into JavaScript before Vercel traces the Function dependencies.
await bundle({
  entryPoints: ['shared/portfolio-entry.mjs'],
  outfile: 'shared/portfolio.generated.mjs',
  bundle: true,
  packages: 'external',
  platform: 'node',
  format: 'esm',
  target: 'node24',
})
