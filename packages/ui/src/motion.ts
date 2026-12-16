import { useLayoutEffect, useRef, type RefObject } from 'react'

/**
 * Motion helpers for what CSS alone cannot do: let something that unmounts
 * play its exit, and slide things that moved from their old place to the new
 * one. Durations, curves and distances come from the motion tokens in
 * `tokens.css`, so reduced motion (which zeroes the distances there) and a
 * theme apply here too. The layout itself always changes at once; these only
 * paint over it, with the Web Animations API, and never touch React state.
 */

/** pop: menus, tooltips, hover previews, rows, tabs. panel: dialogs, panels, notices. */
export type MotionSize = 'pop' | 'panel'

export interface Motion {
  enter: number
  exit: number
  /** Things pushed aside by something entering or leaving. */
  follow: number
  easeOut: string
  easeIn: string
  /** Distance and scale an entering or leaving thing travels; 0 and 1 under reduced motion. */
  rise: number
  scale: number
}

const read = (style: CSSStyleDeclaration, name: string) => style.getPropertyValue(name).trim()

function duration(value: string): number {
  if (value.endsWith('ms')) return parseFloat(value)
  if (value.endsWith('s')) return parseFloat(value) * 1000
  return 0
}

/** The motion tokens as numbers, for an element of `size`. */
export function motion(size: MotionSize, root: Element = document.documentElement): Motion {
  const style = getComputedStyle(root)
  const pop = size === 'pop'
  return {
    enter: duration(read(style, pop ? '--topos-duration-pop-in' : '--topos-duration-enter')),
    exit: duration(read(style, pop ? '--topos-duration-pop-out' : '--topos-duration-exit')),
    follow: duration(read(style, '--topos-duration-enter')),
    easeOut: read(style, '--topos-ease-out') || 'ease-out',
    easeIn: read(style, '--topos-ease-in') || 'ease-in',
    rise: parseFloat(read(style, '--topos-motion-rise')) || 0,
    scale: parseFloat(read(style, '--topos-motion-scale')) || 1,
  }
}

const canAnimate = (node: Element): node is HTMLElement => typeof (node as HTMLElement).animate === 'function'

/**
 * Put `node` (detached, or a copy) back into `parent` at the viewport box
 * `rect`, fixed and inert, play its exit, then remove it. Pop-sized things only
 * fade; panels also sink.
 */
function playExit(node: HTMLElement, rect: DOMRect, size: MotionSize, parent: Element, extra?: () => void): void {
  const m = motion(size)
  if (m.exit <= 0 || !canAnimate(node)) return
  node.setAttribute('aria-hidden', 'true')
  node.inert = true
  node.removeAttribute('id')
  node.removeAttribute('data-flip')
  for (const child of node.querySelectorAll('[id]')) child.removeAttribute('id')
  Object.assign(node.style, {
    position: 'fixed',
    left: `${rect.left}px`,
    top: `${rect.top}px`,
    width: `${rect.width}px`,
    height: `${rect.height}px`,
    margin: '0',
    boxSizing: 'border-box',
    transform: 'none',
    animation: 'none',
    pointerEvents: 'none',
    zIndex: '2147483000',
  })
  if (node instanceof HTMLDialogElement) node.setAttribute('open', '')
  // the old parent keeps the styles that depend on where it sat
  parent.append(node)
  extra?.()
  const to = size === 'pop' ? { opacity: 0 } : { opacity: 0, transform: `translateY(${m.rise}px) scale(${m.scale})` }
  const run = node.animate([{ opacity: 1, transform: 'none' }, to], { duration: m.exit, easing: m.easeIn, fill: 'forwards' })
  const done = () => node.remove()
  run.finished.then(done, done)
}

/** A scrim like a modal dialog's backdrop, fading out with it. */
function scrimOut(): void {
  const m = motion('panel')
  const scrim = document.createElement('div')
  scrim.className = 'topos-scrim-ghost'
  scrim.setAttribute('aria-hidden', 'true')
  document.body.append(scrim)
  if (typeof scrim.animate !== 'function') return scrim.remove()
  const run = scrim.animate([{ opacity: 1 }, { opacity: 0 }], { duration: m.exit, easing: m.easeIn, fill: 'forwards' })
  const done = () => scrim.remove()
  run.finished.then(done, done)
}

export interface ExitOptions {
  size: MotionSize
  /** A modal dialog: its backdrop fades out too. */
  modal?: boolean
}

/**
 * Let the element in `ref` play its exit when the component unmounts. Just
 * before React removes it, a copy takes its place and fades out; callers keep
 * rendering it only while open, as before.
 */
export function useExitAnimation(ref: RefObject<HTMLElement | null>, { size, modal = false }: ExitOptions): void {
  useLayoutEffect(() => {
    const node = ref.current
    const mounted = performance.now()
    return () => {
      // Strict mode unmounts and remounts at once in development: no exit for that.
      if (!node?.isConnected || performance.now() - mounted < 32) return
      const rect = node.getBoundingClientRect()
      if (rect.width === 0 && rect.height === 0) return
      const parent = node.parentElement ?? document.body
      playExit(node.cloneNode(true) as HTMLElement, rect, size, parent, modal ? scrimOut : undefined)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one element per mount; size and modal do not change while mounted
  }, [])
}

interface Placed {
  node: HTMLElement
  /** Viewport box, where an exit plays. */
  rect: DOMRect
  /** Offset from the container, scroll included, so scrolling is not a move. */
  x: number
  y: number
}

/**
 * Animate a list whose items carry `data-flip="<stable key>"`: after each
 * render, an item that moved slides from its old place, a new one fades in
 * (after the first render), and a removed one fades out where it was while
 * the rest close the gap. `size` sets the enter and exit timing.
 */
export interface FlipOptions {
  size?: MotionSize
  /** Fade new items in; off when their stylesheet already animates the entrance. */
  enter?: boolean
}

export function useFlip(container: RefObject<HTMLElement | null>, { size = 'pop', enter = true }: FlipOptions = {}): void {
  const last = useRef<Map<string, Placed> | null>(null)
  useLayoutEffect(() => {
    const root = container.current
    if (!root) return
    const base = root.getBoundingClientRect()
    const now = new Map<string, Placed>()
    for (const node of root.querySelectorAll<HTMLElement>('[data-flip]')) {
      const rect = node.getBoundingClientRect()
      now.set(node.dataset.flip ?? '', {
        node,
        rect,
        x: rect.left - base.left + root.scrollLeft,
        y: rect.top - base.top + root.scrollTop,
      })
    }
    const before = last.current
    last.current = now
    if (!before) return
    const m = motion(size)
    for (const [key, item] of now) {
      if (!canAnimate(item.node)) continue
      const was = before.get(key)
      if (!was) {
        if (enter && m.enter > 0) {
          item.node.animate(
            [
              { opacity: 0, transform: `translateY(${-m.rise}px)` },
              { opacity: 1, transform: 'none' },
            ],
            {
              duration: m.enter,
              easing: m.easeOut,
            },
          )
        }
        continue
      }
      const dx = was.x - item.x
      const dy = was.y - item.y
      // reduced motion zeroes the rise token: then nothing slides, it is simply there
      if ((dx || dy) && m.rise > 0 && m.follow > 0) {
        item.node.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], {
          duration: m.follow,
          easing: m.easeOut,
        })
      }
    }
    for (const [key, gone] of before) {
      // React has detached the node and will not touch it again; it plays its own exit.
      if (!now.has(key) && !gone.node.isConnected) playExit(gone.node, gone.rect, size, root)
    }
  })
}
