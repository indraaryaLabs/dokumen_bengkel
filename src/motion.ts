import { flushSync } from 'react-dom'

let active: Animation | null = null

export function motionAllowed() {
  return !window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export function changeView(update: () => void, selector = '.workspace') {
  active?.cancel()
  if (!motionAllowed()) {
    update()
    return
  }

  flushSync(update)
  const surface = document.querySelector(selector)
  if (!surface || typeof surface.animate !== 'function') return
  active = surface.animate([{ opacity: 0.44 }, { opacity: 1 }], {
    duration: 440,
    easing: 'cubic-bezier(.2,.72,.16,1)',
  })
}
