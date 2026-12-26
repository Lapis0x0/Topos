import { flushSync } from 'react-dom'
import { motion, springAt, type SpringState } from '@topos/ui'

/** Where on a page its own title is; a view that draws one marks the element with this attribute. */
export const PAGE_TITLE = 'data-page-title'

interface Box {
  left: number
  top: number
  width: number
  height: number
}

const boxOf = (element: Element): Box => {
  const { left, top, width, height } = element.getBoundingClientRect()
  return { left, top, width, height }
}

/** A still picture of a page, to stay under what grows over it. */
function pictureOf(pane: HTMLElement): { picture: HTMLElement; settle: () => void } {
  const picture = pane.cloneNode(true) as HTMLElement
  picture.inert = true
  picture.setAttribute('aria-hidden', 'true')
  picture.setAttribute('data-exiting', '')
  for (const name of ['data-tab', 'data-area', 'data-address', 'data-view-address']) picture.removeAttribute(name)
  const copies = [picture, ...picture.querySelectorAll<HTMLElement>('*')]
  const originals = [pane, ...pane.querySelectorAll<HTMLElement>('*')]
  const scrolled: [HTMLElement, number][] = []
  copies.forEach((copy, i) => {
    copy.removeAttribute('id')
    copy.removeAttribute('data-flip')
    copy.removeAttribute(PAGE_TITLE)
    const original = originals[i]!
    // what a clone leaves behind: typed text and scroll positions
    if (original instanceof HTMLTextAreaElement) (copy as HTMLTextAreaElement).value = original.value
    if (original.scrollTop > 0) scrolled.push([copy, original.scrollTop])
  })
  return { picture, settle: () => scrolled.forEach(([copy, top]) => (copy.scrollTop = top)) }
}

/** Ends the expansion in progress at once. */
let finish: (() => void) | undefined

/**
 * Open an address out of `source`, an element that already shows part of it (a
 * backlink, a hover preview, a tab in the hand): the element's box grows into the sheet the page
 * opens on, and its title into the page's title. `open` changes the layout
 * and returns the tab's id. For what shows nothing yet, such as a row of the
 * file tree, just open: there is nothing to grow.
 */
export function expandInto(source: Element, open: () => string): void {
  finish?.()
  const m = motion('panel')
  const from = boxOf(source)
  // reduced motion zeroes the rise token
  if (m.rise === 0 || m.omega <= 0 || from.width === 0 || from.height === 0) return void open()
  const label = source.querySelector<HTMLElement>('.topos-card-title, .topos-row-title, .topos-tab-title')
  const labelBox = label && boxOf(label)
  const labelSize = label ? parseFloat(getComputedStyle(label).fontSize) : 0
  const pages = new Map(
    [...document.querySelectorAll<HTMLElement>('.topos-stage .topos-pane:not([hidden])')].map((pane) => [pane.dataset.tab, pane]),
  )
  const stacks = new Set(document.querySelectorAll('.topos-stage .topos-stack'))
  const pictures = new Map([...pages].map(([tab, pane]) => [tab, pictureOf(pane)]))
  const shownBefore = new Map([...pages].map(([tab, pane]) => [tab, pane.dataset.shown]))

  let tab = ''
  flushSync(() => {
    tab = open()
  })
  const pane = document.querySelector<HTMLElement>(`.topos-stage .topos-pane[data-tab="${CSS.escape(tab)}"]:not([hidden])`)
  const body = pane?.parentElement
  const stack = pane?.closest<HTMLElement>('.topos-stack')
  if (!pane || !body || !stack) return
  const fresh = !stacks.has(stack)
  // the page was already there
  if (!fresh && shownBefore.get(tab) === pane.dataset.shown) return

  const sheet = body.querySelector<HTMLElement>(':scope > .topos-sheet')
  const added: HTMLElement[] = []
  const under = fresh ? undefined : pictures.get(tab)
  if (under) {
    sheet!.after(under.picture)
    under.settle()
    added.push(under.picture)
  }
  if (fresh) {
    // the source itself becomes the new sheet, so nothing in the stack makes an entrance or a slide of its own
    for (const own of stack.getAnimations({ subtree: true })) own.cancel()
    sheet!.style.opacity = '0'
  }
  // over the docks while it grows: the source may be in one
  const workbench = body.closest<HTMLElement>('.topos-workbench')
  workbench?.setAttribute('data-expanding', '')
  const paper = document.createElement('div')
  paper.className = 'topos-expand-paper'
  pane.before(paper)
  added.push(paper)

  const rest = boxOf(body)
  let ghost: HTMLElement | undefined
  if (label && labelBox) {
    ghost = document.createElement('div')
    ghost.className = 'topos-expand-title'
    ghost.setAttribute('aria-hidden', 'true')
    ghost.textContent = label.textContent
    body.append(ghost)
    added.push(ghost)
  }

  const bar = stack.querySelector<HTMLElement>(':scope > .topos-tabbar')
  let g: SpringState = { offset: 1, velocity: 0 }
  // the title aims at the page's title once the page has drawn it; until then it rides on the paper
  let title: { x: SpringState; y: SpringState; k: SpringState } | undefined
  let target: { left: number; top: number } | undefined
  let hidden: HTMLElement | undefined
  let last = performance.now()
  let frame = 0

  const paint = () => {
    const at = g.offset
    // the stack may itself be sliding to its place, so everything is measured from where it is now
    const now = boxOf(body)
    const dx = (from.left - now.left) * at
    const dy = (from.top - now.top) * at
    const sx = Math.max(1, rest.width + (from.width - rest.width) * at) / rest.width
    const sy = Math.max(1, rest.height + (from.height - rest.height) * at) / rest.height
    paper.style.transform = `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`
    const text = Math.max(0, Math.min(1, (0.34 - at) / 0.3))
    pane.style.opacity = String(text)
    // the text comes in on the paper, not ahead of it
    pane.style.transform = `translate(${dx}px, ${dy}px)`
    if (fresh && bar) bar.style.opacity = String(text)
    if (!ghost || !labelBox) return
    const real = pane.querySelector<HTMLElement>(`[${PAGE_TITLE}]`)
    if (real && !target) {
      const box = boxOf(real)
      const style = getComputedStyle(real)
      Object.assign(ghost.style, { font: style.font, width: `${box.width}px` })
      const size = parseFloat(style.fontSize)
      const left = box.left - now.left - dx
      const top = box.top - now.top - dy
      // a page opened at a line further down has its title out of sight: it only fades then
      if (top > 0 && top < rest.height) {
        target = { left, top }
        // one title at a time: the page's own shows once the flying one has landed on it
        hidden = real
        real.style.opacity = '0'
        const k = labelSize / size
        const middle = labelBox.top + labelBox.height / 2 - (box.height * k) / 2
        title = {
          x: { offset: (labelBox.left - now.left - left) * at, velocity: 0 },
          y: { offset: (middle - now.top - top) * at, velocity: 0 },
          k: { offset: (k - 1) * at, velocity: 0 },
        }
      }
    }
    if (target && title) {
      ghost.style.opacity = '1'
      ghost.style.transform = `translate(${target.left + title.x.offset}px, ${target.top + title.y.offset}px) scale(${1 + title.k.offset})`
    } else {
      ghost.style.opacity = String(Math.max(0, at * 2 - 1))
      ghost.style.fontSize = `${labelSize}px`
      ghost.style.transform = `translate(${dx + labelBox.left - from.left}px, ${dy + labelBox.top - from.top}px)`
    }
  }
  const tick = () => {
    const time = performance.now()
    const seconds = Math.min(0.034, (time - last) / 1000)
    last = time
    g = springAt(g, m.omega, seconds)
    if (title)
      title = { x: springAt(title.x, m.omega, seconds), y: springAt(title.y, m.omega, seconds), k: springAt(title.k, m.omega, seconds) }
    if (g.offset < 0.004 || !pane.isConnected) return finish?.()
    paint()
    frame = requestAnimationFrame(tick)
  }
  finish = () => {
    finish = undefined
    cancelAnimationFrame(frame)
    for (const element of added) element.remove()
    workbench?.removeAttribute('data-expanding')
    pane.style.removeProperty('transform')
    for (const element of [pane, bar, sheet, hidden]) element?.style.removeProperty('opacity')
  }
  paint()
  frame = requestAnimationFrame(tick)
}
