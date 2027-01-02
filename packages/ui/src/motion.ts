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
  /** How stiff the spring is that slides things to their new place, per second. */
  omega: number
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
    omega: parseFloat(read(style, pop ? '--topos-spring-pop' : '--topos-spring-panel')) || 0,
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
  // a menu or a notice in a dialog is not part of it
  for (const layer of node.querySelectorAll('[popover]')) layer.remove()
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
  // what it stands in for was in the top layer
  if (node.hasAttribute('popover')) node.showPopover()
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
  // eslint-disable-next-line no-restricted-syntax -- stands in for the backdrop of a dialog that closed; nothing to use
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
  // eslint-disable-next-line no-restricted-syntax -- outside the window, only for the browser to take its picture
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

/** One axis of a critically damped spring: how far from rest it is, and how fast it moves (px, px/s). */
export interface SpringState {
  offset: number
  velocity: number
}

/** The spring `seconds` later. It never overshoots from rest, and a new spring may start from any state. */
export function springAt({ offset, velocity }: SpringState, omega: number, seconds: number): SpringState {
  const c = velocity + omega * offset
  const e = Math.exp(-omega * seconds)
  return { offset: (offset + c * seconds) * e, velocity: (velocity - omega * c * seconds) * e }
}

/** After this many time constants a spring is within a pixel of rest even across a whole window. */
const SETTLE = 9
const FRAME = 1 / 60

const AXES = ['x', 'y', 'w', 'h'] as const
type Axis = (typeof AXES)[number]
type Springs = Record<Axis, SpringState>

/** A slide in progress, kept so the next one can take over from where it is and how fast it goes. */
interface Slide {
  run: Animation
  started: number
  omega: number
  from: Springs
}
const slides = new WeakMap<HTMLElement, Slide>()

function velocities(node: HTMLElement): Record<Axis, number> {
  const slide = slides.get(node)
  const seconds = slide ? (performance.now() - slide.started) / 1000 : 0
  const at = (axis: Axis) => (slide && seconds < SETTLE / slide.omega ? springAt(slide.from[axis], slide.omega, seconds).velocity : 0)
  return { x: at('x'), y: at('y'), w: at('w'), h: at('h') }
}

/** Slide `node` from `from` to its own place. `size` (its resting width and height) makes it stretch as well. */
function slide(node: HTMLElement, from: Springs, omega: number, size?: { width: number; height: number }): void {
  const duration = SETTLE / omega
  const steps = Math.ceil(duration / FRAME)
  const frames: Keyframe[] = []
  for (let step = 0; step <= steps; step++) {
    const at = (axis: Axis) => springAt(from[axis], omega, (step / steps) * duration).offset
    const px = (value: number) => `${Math.round(value * 100) / 100}px`
    const move = `translate(${px(at('x'))}, ${px(at('y'))})`
    const stretch = (rest: number, extra: number) => (Math.max(1, rest + extra) / rest).toFixed(4)
    frames.push({
      transform: step === steps ? 'none' : size ? `${move} scale(${stretch(size.width, at('w'))}, ${stretch(size.height, at('h'))})` : move,
    })
  }
  const run = node.animate(frames, { duration: duration * 1000 })
  const entry: Slide = { run, started: performance.now(), omega, from }
  slides.set(node, entry)
  const done = () => {
    if (slides.get(node) === entry) slides.delete(node)
  }
  run.finished.then(done, done)
}

/** Let `node` slide to its place from the viewport point `from`. Resolves when it is there. */
export async function slideFrom(node: HTMLElement, from: { left: number; top: number }, size: MotionSize): Promise<void> {
  const m = motion(size)
  if (m.rise === 0 || m.omega <= 0 || !canAnimate(node)) return
  const rest = node.getBoundingClientRect()
  const still = { offset: 0, velocity: 0 }
  slide(
    node,
    { x: { offset: from.left - rest.left, velocity: 0 }, y: { offset: from.top - rest.top, velocity: 0 }, w: still, h: still },
    m.omega,
  )
  await slides.get(node)!.run.finished
}

interface Placed {
  node: HTMLElement
  /** Viewport box, where an exit plays. */
  rect: DOMRect
  /** Offset from the container, scroll included, so scrolling is not a move. */
  x: number
  y: number
  /** How fast it was sliding. */
  velocity: Record<Axis, number>
}

/**
 * Animate items that carry `data-flip="<stable key>"`: after each render, an
 * item that moved slides from where it was on screen, on a spring that does
 * not overshoot; a new one fades in (after the first render), and a removed
 * one fades out where it was. A change in the middle of a slide goes on from
 * the item's place and speed at that moment, so nothing jumps. `size` sets the
 * timing. Attributes of an item say more:
 *
 * - `data-flip-from` (`left`, `right`, `up`, `down`, `shrink`, `grow`, `fade`):
 *   where it comes from and goes to; `none` only slides, without a fade when it
 *   is new or gone.
 * - `data-flip-by`: which point of a box that changes size is followed. The top
 *   left corner by default; `center`, for text centered in it; `end`, for what
 *   sits at its end; `box` stretches the item from its old box, for a plain
 *   surface with nothing in it.
 *
 * An item inside another moves only by what the outer one does not already
 * move it. Run it in a component that renders when the items change, and not
 * while something is dragged by hand.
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

/** The items of `root`: one inside a nested list belongs to that list's own useFlip. */
const itemsOf = (root: HTMLElement) =>
  [...root.querySelectorAll<HTMLElement>('[data-flip]')].filter((node) => node.parentElement?.closest('[data-flip-root]') === root)

function measure(root: HTMLElement): Map<string, Placed> | null {
  const nodes = itemsOf(root)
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
      velocity: velocities(node),
    })
  }
  return placed
}

/** How far the item's followed point is from where it was. */
function shift(node: HTMLElement, old: Placed, item: Placed): { x: number; y: number } {
  const x = old.x - item.x
  const y = old.y - item.y
  const grown = old.rect.width - item.rect.width
  switch (node.dataset.flipBy) {
    case 'center':
      return { x: x + grown / 2, y }
    case 'end':
      return { x: x + grown, y }
    default:
      return { x, y }
  }
}

const shown = (rect: DOMRect) => rect.width > 0 && rect.height > 0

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
    if (!root || !was) return
    // where things rest, without the slides still running; those that go on start again below
    for (const node of itemsOf(root)) {
      const running = slides.get(node)
      if (!running) continue
      slides.delete(node)
      running.run.cancel()
    }
    if (when && !when()) return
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
    const shifts = new Map<HTMLElement, { x: number; y: number }>()
    for (const [key, item] of now) {
      const old = was.get(key)
      if (old && shown(old.rect) && shown(item.rect)) shifts.set(item.node, shift(item.node, old, item))
    }
    for (const [key, item] of now) {
      const old = was.get(key)
      const { node } = item
      if (!canAnimate(node) || !(seen(item.rect) || (old && seen(old.rect)))) continue
      if (!old) {
        if (enter && m.enter > 0 && node.dataset.flipFrom !== 'none') {
          node.animate(
            [
              { opacity: 0, transform: offset(node, m) ?? `translateY(${-m.rise}px)` },
              { opacity: 1, transform: 'none' },
            ],
            { duration: m.enter, easing: m.easeOut },
          )
        }
        continue
      }
      const own = shifts.get(node)
      // reduced motion zeroes the rise token: then nothing slides, it is simply there
      if (!own || m.rise === 0 || m.omega <= 0) continue
      const outer = outerShift(node, root, shifts)
      const stretches = node.dataset.flipBy === 'box'
      const rest = { width: item.rect.width, height: item.rect.height }
      const from: Springs = {
        x: { offset: own.x - outer.x, velocity: old.velocity.x },
        y: { offset: own.y - outer.y, velocity: old.velocity.y },
        w: { offset: stretches ? old.rect.width - rest.width : 0, velocity: old.velocity.w },
        h: { offset: stretches ? old.rect.height - rest.height : 0, velocity: old.velocity.h },
      }
      if (AXES.every((axis) => Math.abs(from[axis].offset) < 0.5 && Math.abs(from[axis].velocity) < 4)) continue
      slide(node, from, m.omega, stretches ? rest : undefined)
    }
    for (const [key, gone] of was) {
      // React has detached the node and will not touch it again; it plays its own exit.
      if (!now.has(key) && !gone.node.isConnected && seen(gone.rect) && gone.node.dataset.flipFrom !== 'none')
        playExit(gone.node, gone.rect, size, root, undefined, offset(gone.node, m, true))
    }
  })
}

/** How far the nearest enclosing item that slides carries `node` along. */
function outerShift(node: HTMLElement, root: HTMLElement, shifts: Map<HTMLElement, { x: number; y: number }>): { x: number; y: number } {
  for (let up = node.parentElement; up && up !== root; up = up.parentElement) {
    const outer = shifts.get(up)
    if (outer) return outer
  }
  return { x: 0, y: 0 }
}
