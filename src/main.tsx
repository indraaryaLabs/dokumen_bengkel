import { lazy, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/geist'
import '@fontsource-variable/geist-mono'
import './styles.css'
import './workspace.css'
import './document-workflow.css'
import './appearance.css'
import { App } from './App'

declare const __VERCEL_PREVIEW_DEMO__: boolean

const root = createRoot(document.getElementById('root')!)
const demoHost = location.hostname.endsWith('.vercel.app') || ['localhost', '127.0.0.1'].includes(location.hostname)

if (__VERCEL_PREVIEW_DEMO__ && demoHost) {
  const DemoApp = lazy(() => import('./DemoApp').then(module => ({ default: module.DemoApp })))
  root.render(<Suspense fallback={null}><DemoApp /></Suspense>)
} else {
  root.render(<App />)
}
