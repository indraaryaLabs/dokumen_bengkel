import { defineConfig } from 'vite'

export default defineConfig(({ mode }) => ({
  define: {
    __VERCEL_PREVIEW_DEMO__: JSON.stringify(mode === 'vercel-demo' && process.env.VERCEL_ENV === 'preview'),
  },
  build: { outDir: 'build-client', emptyOutDir: true, assetsInlineLimit: 0 },
}))
