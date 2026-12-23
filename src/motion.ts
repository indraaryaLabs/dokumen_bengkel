import { flushSync } from 'react-dom'

const animations = new WeakMap<Element, Animation>()

export function motionAllowed() {
  return !window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export function changeView(update: () => void, selector = '.workspace', duration = 680) {
  if (!motionAllowed()) {
    update()
    return
  }

  flushSync(update)
  const surface = document.querySelector(selector)
  if (!surface || typeof surface.animate !== 'function') return
  animations.get(surface)?.cancel()
  const animation = surface.animate([{ opacity: .62 }, { opacity: 1 }], { duration, easing: 'cubic-bezier(.2,.72,.22,1)' })
  const paper = surface.matches('.editor-grid') ? surface.querySelector('.editor-preview, .editor-form:not([hidden])')
    : surface.querySelector('.page-heading, .editor-topline, .detail-identity')
  paper?.animate([{ transform: 'translate3d(0, 8px, 0)' }, { transform: 'translate3d(0, 0, 0)' }], {
    duration: Math.min(duration, 760), easing: 'cubic-bezier(.16,1,.3,1)',
  })
  animations.set(surface, animation)
  animation.onfinish = () => { if (animations.get(surface) === animation) animations.delete(surface) }
}
