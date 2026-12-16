import { flushSync } from 'react-dom'

let active: ViewTransition | undefined

export function motionAllowed() {
  return !window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export function changeView(update: () => void) {
  if (!motionAllowed() || typeof document.startViewTransition !== 'function') {
    update()
    return
  }

  active?.skipTransition()
  const transition = document.startViewTransition(() => flushSync(update))
  active = transition
  void transition.finished.catch(() => undefined).finally(() => {
    if (active === transition) active = undefined
  })
}
