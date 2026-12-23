import { flushSync } from 'react-dom'

const animations = new WeakMap<Element, Animation>()

export function motionAllowed() {
  return !window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export function changeView(update: () => void, selector = '.workspace', duration = 680) {
  flushSync(update)
  if (!motionAllowed()) return
  const surface = document.querySelector(selector)
  if (!surface || typeof surface.animate !== 'function') return
  animations.get(surface)?.cancel()
  const animation = surface.animate([{ opacity: .83 }, { opacity: 1 }], { duration, easing: 'cubic-bezier(.2,.72,.22,1)' })
  animations.set(surface, animation)
  animation.onfinish = () => { if (animations.get(surface) === animation) animations.delete(surface) }
}
