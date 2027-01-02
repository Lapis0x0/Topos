import type { PointerEvent as ReactPointerEvent } from 'react'
import { flushSync } from 'react-dom'
import type { Context } from '@topos/cordis'
import { slideFrom } from '@topos/ui'
import { expandInto } from '../framework/expand.ts'
import { Observable } from '../store.ts'
import { locateTab, type Drop, type Edge } from './tree.ts'

export interface TabDrag {
  tab: string
  /** Where letting go would put it; undefined for back where it was. */
  over?: Drop
  /** Let go, and on its way to its place. */
  landing?: boolean
}

/** The tab being dragged, if any. Its handle hides while a copy of it follows the pointer. */
export const tabDrag = new Observable<TabDrag | null>(null)

/** How far the pointer moves with the button down before a press becomes a drag. */
const THRESHOLD = 5
/** How far a tab resists leaving its bar, so sorting does not need a steady hand. */
const HOLD = 14

/** The side of a page the point is near, or its middle. */
function sideAt(box: DOMRect, x: number, y: number): 'left' | 'right' | 'top' | 'bottom' | undefined {
  const sides = [
    ['left', (x - box.left) / box.width],
    ['right', (box.right - x) / box.width],
    ['top', (y - box.top) / box.height],
    ['bottom', (box.bottom - y) / box.height],
  ] as const
  const [side, distance] = sides.reduce((best, entry) => (entry[1] < best[1] ? entry : best))
  return distance < 0.25 ? side : undefined
}

/**
 * The place among a bar's other tabs for one held at `x`. Read from the layout,
 * not the screen: tabs may still be sliding out of the way.
 */
function placeIn(bar: HTMLElement, tab: string, x: number): number {
  const start = bar.getBoundingClientRect().left - bar.scrollLeft
  const others = [...bar.querySelectorAll<HTMLElement>('[data-tab-index]')].filter((handle) => handle.dataset.flip !== tab)
  return others.filter((handle) => start + handle.offsetLeft - bar.offsetLeft + handle.offsetWidth / 2 < x).length
}

/**
 * Follow a press on a tab's handle. Once it moves, the tab is in the hand: it
 * sorts among its neighbours at once, and lands in another bar, on an edge, or
 * beside a page, where it grows into a sheet of its own. Escape puts it back.
 */
export function pressTab(ctx: Context, event: ReactPointerEvent<HTMLElement>, tab: string): void {
  if (event.button !== 0 || event.pointerType === 'touch') return
  const handle = event.currentTarget
  const pointer = event.pointerId
  const start = { x: event.clientX, y: event.clientY }
  let held: HTMLElement | undefined
  let origin: DOMRect
  let from = 0

  const place = () => {
    const found = locateTab(ctx.workspace.layout.getSnapshot(), tab)
    return found && { stack: found.stack, index: found.stack.tabs.findIndex((other) => other.id === tab) }
  }
  /** Sort within its own stack. The layout counts an index with the tab still in place. */
  const sort = (to: number) => {
    const at = place()
    if (at && at.index !== to) ctx.workspace.move(tab, { kind: 'stack', stack: at.stack.id, index: to > at.index ? to + 1 : to })
  }

  const lift = () => {
    origin = handle.getBoundingClientRect()
    from = place()?.index ?? 0
    held = document.createElement('div')
    held.className = 'topos-held-tab'
    held.setAttribute('aria-hidden', 'true')
    const copy = handle.cloneNode(true) as HTMLElement
    for (const name of ['data-flip', 'data-tab-index', 'data-address', 'data-active']) copy.removeAttribute(name)
    held.append(copy)
    Object.assign(held.style, {
      left: `${origin.left}px`,
      top: `${origin.top}px`,
      width: `${origin.width}px`,
      height: `${origin.height}px`,
    })
    // eslint-disable-next-line no-restricted-syntax -- the tab in the hand, under the pointer and not to be used
    document.body.append(held)
    tabDrag.set({ tab })
  }

  /** What is under the pointer, as a place to let go. */
  const dropAt = (x: number, y: number, center: number): Drop | undefined => {
    const target = document.elementFromPoint(x, y)
    const edge = target?.closest<HTMLElement>('.topos-edge-target')
    if (edge) return { kind: 'edge', edge: edge.dataset.edge as Edge }
    const stack = target?.closest<HTMLElement>('.topos-stack')
    const at = place()
    if (!stack || !at) return undefined
    const id = stack.dataset.stack!
    const own = id === at.stack.id
    const bar = target!.closest<HTMLElement>('.topos-tabbar')
    if (bar) {
      const index = placeIn(bar, tab, center)
      if (!own) return { kind: 'stack', stack: id, index }
      sort(index)
      return undefined
    }
    const body = target!.closest<HTMLElement>('.topos-stack-body')
    if (!body) return undefined
    const side = sideAt(body.getBoundingClientRect(), x, y)
    // a stack's only tab is already all there is of it
    if (own && (!side || at.stack.tabs.length === 1)) return undefined
    return side ? { kind: 'split', stack: id, side } : { kind: 'stack', stack: id }
  }

  const onMove = (move: PointerEvent) => {
    if (move.pointerId !== pointer) return
    const dx = move.clientX - start.x
    const dy = move.clientY - start.y
    if (!held) {
      if (Math.hypot(dx, dy) < THRESHOLD) return
      lift()
    }
    const free = Math.sign(dy) * Math.max(0, Math.abs(dy) - HOLD)
    held!.style.transform = `translate(${dx}px, ${free}px)`
    const over = dropAt(move.clientX, move.clientY, origin.left + dx + origin.width / 2)
    if (JSON.stringify(over) !== JSON.stringify(tabDrag.getSnapshot()?.over)) tabDrag.set({ tab, over })
    // sorting may move the handle in the page, which lets go of the pointer
    if (handle.isConnected && !handle.hasPointerCapture(pointer)) handle.setPointerCapture(pointer)
  }

  const stop = () => {
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', onUp)
    window.removeEventListener('pointercancel', cancel)
    window.removeEventListener('keydown', onKey, true)
  }

  /** Bring what is in the hand to the tab's handle, wherever that is now. */
  const land = (element: HTMLElement) => {
    const landing: TabDrag = { tab, landing: true }
    flushSync(() => tabDrag.set(landing))
    const done = () => {
      element.remove()
      if (tabDrag.getSnapshot() === landing) tabDrag.set(null)
    }
    const home = [...document.querySelectorAll<HTMLElement>('.topos-tabbar [data-tab-index]')].find((other) => other.dataset.flip === tab)
    if (!home) return done()
    const was = element.getBoundingClientRect()
    // where the handle rests: it may itself be sliding there
    for (const slide of home.getAnimations()) slide.cancel()
    const rest = home.getBoundingClientRect()
    Object.assign(element.style, { transform: 'none', left: `${rest.left}px`, top: `${rest.top}px` })
    void slideFrom(element, was, 'pop').then(done, done)
  }

  const onUp = (up: PointerEvent) => {
    if (up.pointerId !== pointer) return
    stop()
    const element = held
    const over = tabDrag.getSnapshot()?.over
    if (!element) return
    if (over?.kind === 'split') {
      expandInto(element, () => {
        ctx.workspace.move(tab, over)
        tabDrag.set(null)
        return tab
      })
      return element.remove()
    }
    if (over) flushSync(() => ctx.workspace.move(tab, over))
    land(element)
  }
  const cancel = () => {
    stop()
    if (!held) return
    const element = held
    flushSync(() => sort(from))
    land(element)
  }
  const onKey = (key: KeyboardEvent) => {
    if (key.key !== 'Escape' || !held) return
    key.preventDefault()
    key.stopPropagation()
    cancel()
  }
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', onUp)
  window.addEventListener('pointercancel', cancel)
  window.addEventListener('keydown', onKey, true)
}
