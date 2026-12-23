import { flushSync } from 'react-dom'

const animations = new WeakMap<Element, Animation>()
type Direction = 'forward' | 'backward' | 'section'
let transition: ViewTransition | undefined
let version = 0

export function motionAllowed() {
  return !window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export function changeView(update: () => void, { selector = '.workspace', direction = 'section', after }: {
  selector?: string; direction?: Direction; after?: () => void
} = {}) {
  const step = ++version
  const commit = () => {
    if (step !== version) return
    flushSync(update)
    after?.()
  }
  transition?.skipTransition()
  if (!motionAllowed()) { commit(); return }
  if (document.startViewTransition) {
    const root = document.documentElement
    root.dataset.navigation = direction
    transition = document.startViewTransition(commit)
    void transition.ready.catch(() => undefined)
    void transition.finished.finally(() => {
      if (step === version) { delete root.dataset.navigation; transition = undefined }
    }).catch(() => undefined)
    return
  }
  commit()
  const surface = document.querySelector(selector)
  if (!surface || typeof surface.animate !== 'function') return
  animations.get(surface)?.cancel()
  const shift = direction === 'forward' ? 10 : direction === 'backward' ? -10 : 0
  const animation = surface.animate([
    { opacity: .35, transform: `translateX(${shift}px)` },
    { opacity: 1, transform: 'translateX(0)' },
  ], { duration: 500, easing: 'cubic-bezier(.2,.72,.22,1)' })
  animations.set(surface, animation)
  animation.onfinish = () => { if (animations.get(surface) === animation) animations.delete(surface) }
}
