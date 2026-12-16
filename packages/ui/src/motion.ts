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
function playExit(node: HTMLElement, rect: DOMRect, size: MotionSize, parent: Element, extra?: () => void, away?: string): void {
  const m = motion(size)
  if (m.exit <= 0 || !canAnimate(node)) return
  // marked, so tests and styles can tell it from the live element it stands in for
  node.setAttribute('data-exiting', '')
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
  const to = away
    ? { opacity: 0, transform: away }
    : size === 'pop'
      ? { opacity: 0 }
      : { opacity: 0, transform: `translateY(${m.rise}px) scale(${m.scale})` }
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

/** Room around a drag image, so its shadow is part of the picture. */
const DRAG_IMAGE_PAD = 12

/**
 * Show a lifted copy of `source` under the pointer while it is dragged, in
 * place of the browser's flat snapshot: on its own background, with the lift
 * shadow. Call it in dragstart; the pointer keeps its spot on the copy.
 */
export function liftDragImage(event: { dataTransfer: DataTransfer; clientX: number; clientY: number }, source: HTMLElement): void {
  if (typeof event.dataTransfer.setDragImage !== 'function') return
  const rect = source.getBoundingClientRect()
  const frame = document.createElement('div')
  frame.className = 'topos-drag-image'
  const copy = source.cloneNode(true) as HTMLElement
  for (const node of [copy, ...copy.querySelectorAll<HTMLElement>('[id], [data-flip]')]) {
    node.removeAttribute('id')
    node.removeAttribute('data-flip')
  }
  copy.style.width = `${rect.width}px`
  frame.append(copy)
  document.body.append(frame)
  event.dataTransfer.setDragImage(frame, event.clientX - rect.left + DRAG_IMAGE_PAD, event.clientY - rect.top + DRAG_IMAGE_PAD)
  // the browser takes its picture now; the copy is not needed after this task
  setTimeout(() => frame.remove())
}

/** How far a panel travels in from its edge, as the design canvas says. */
const PANEL_TRAVEL = 24

/**
 * Where an item comes from and goes to, from its `data-flip-from`: an edge it
 * slides in from and back out to, `shrink` for a pane that grows in place,
 * `grow` for a small thing that scales up from the motion scale token (tabs),
 * or `fade` for something that only fades.
 * Nothing moves under reduced motion (the rise token is 0 there).
 */
function offset(node: HTMLElement, m: Motion, leaving = false): string | undefined {
  const from = node.dataset.flipFrom
  if (!from) return undefined
  // small things grow in but only fade out
  if (leaving && from === 'grow') return undefined
  if (m.rise === 0) return 'none'
  switch (from) {
    case 'left':
      return `translateX(${-PANEL_TRAVEL}px)`
    case 'right':
      return `translateX(${PANEL_TRAVEL}px)`
    case 'down':
      return `translateY(${PANEL_TRAVEL}px)`
    case 'up':
      return `translateY(${-PANEL_TRAVEL}px)`
    case 'shrink':
      return 'scale(0.98)'
    case 'fade':
      return 'none'
    case 'grow':
      return `scale(${m.scale})`
    default:
      return undefined
  }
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
 * the rest close the gap. `size` sets the enter and exit timing; an item's
 * `data-flip-from` (`left`, `right`, `up`, `down`, `shrink`, `grow`, `fade`) sets where it
 * comes from and goes. Run it in a component that renders when the items
 * change, and not while something is dragged by hand.
 */
export interface FlipOptions {
  size?: MotionSize
  /** Fade new items in; off when their stylesheet already animates the entrance. */
  enter?: boolean
  /**
   * Animate only when this changed since the last render (compared by
   * identity), so a list that renders on every focus or selection change is
   * not measured each time. Without it, every render is looked at.
   */
  watch?: unknown
  /** Asked when something changed; false plays nothing this time (a change made from the keyboard, say). */
  when?: () => boolean
}

/**
 * Past this many items of its own a list just jumps. Reading positions is
 * cheap (one layout, then reads), and only the items in view animate, so this
 * is only a guard against lists far larger than any screen.
 */
const FLIP_LIMIT = 5000

function measure(root: HTMLElement): Map<string, Placed> | null {
  // an item inside a nested list belongs to that list's own useFlip, and does not count here
  const nodes = [...root.querySelectorAll<HTMLElement>('[data-flip]')].filter(
    (node) => node.parentElement?.closest('[data-flip-root]') === root,
  )
  if (nodes.length > FLIP_LIMIT) return null
  const base = root.getBoundingClientRect()
  const placed = new Map<string, Placed>()
  for (const node of nodes) {
    const rect = node.getBoundingClientRect()
    placed.set(node.dataset.flip ?? '', {
      node,
      rect,
      x: rect.left - base.left + root.scrollLeft,
      y: rect.top - base.top + root.scrollTop,
    })
  }
  return placed
}

export function useFlip(container: RefObject<HTMLElement | null>, { size = 'pop', enter = true, watch, when }: FlipOptions = {}): void {
  // Measured while rendering, before React changes the page: what is on screen
  // now, including anything dragged by hand since the last render.
  const before = useRef<Map<string, Placed> | null>(null)
  const watched = useRef<{ value: unknown } | null>(null)
  /* eslint-disable react-hooks/refs -- the page has to be read before React changes it, and only render runs that early */
  const changed = watch === undefined || watched.current === null || watched.current.value !== watch
  before.current = changed && container.current ? measure(container.current) : null
  /* eslint-enable react-hooks/refs -- end of the read made while rendering */
  useLayoutEffect(() => {
    const root = container.current
    const was = before.current
    before.current = null
    watched.current = { value: watch }
    root?.setAttribute('data-flip-root', '')
    if (!root || !was || (when && !when())) return
    const now = measure(root)
    if (!now) return
    const m = motion(size)
    // what can be seen: the list's box within the window; items outside it change without motion
    const box = root.getBoundingClientRect()
    const top = Math.max(box.top, 0)
    const bottom = Math.min(box.bottom, innerHeight)
    const left = Math.max(box.left, 0)
    const right = Math.min(box.right, innerWidth)
    const seen = (rect: DOMRect) => rect.bottom > top && rect.top < bottom && rect.right > left && rect.left < right
    const moves = new Map<HTMLElement, string>()
    for (const [key, item] of now) {
      const old = was.get(key)
      if (old && (old.x !== item.x || old.y !== item.y)) moves.set(item.node, `${old.x - item.x},${old.y - item.y}`)
    }
    for (const [key, item] of now) {
      const old = was.get(key)
      if (!canAnimate(item.node) || !(seen(item.rect) || (old && seen(old.rect)))) continue
      if (!old) {
        if (enter && m.enter > 0) {
          item.node.animate(
            [
              { opacity: 0, transform: offset(item.node, m) ?? `translateY(${-m.rise}px)` },
              { opacity: 1, transform: 'none' },
            ],
            { duration: m.enter, easing: m.easeOut },
          )
        }
        continue
      }
      const delta = moves.get(item.node)
      // reduced motion zeroes the rise token: then nothing slides, it is simply there
      if (!delta || m.rise === 0 || m.follow <= 0 || carried(item.node, root, moves, delta)) continue
      const [dx, dy] = delta.split(',')
      item.node.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], {
        duration: m.follow,
        easing: m.easeOut,
      })
    }
    for (const [key, gone] of was) {
      // React has detached the node and will not touch it again; it plays its own exit.
      if (!now.has(key) && !gone.node.isConnected && seen(gone.rect))
        playExit(gone.node, gone.rect, size, root, undefined, offset(gone.node, m, true))
    }
  })
}

/** Whether an enclosing item moved by the same amount, and so already carries `node` along. */
function carried(node: HTMLElement, root: HTMLElement, moves: Map<HTMLElement, string>, delta: string): boolean {
  for (let up = node.parentElement; up && up !== root; up = up.parentElement) {
    if (moves.get(up) === delta) return true
  }
  return false
}
