/**
 * `Event.target` as an element, without `instanceof`: in an Obsidian popout
 * the node belongs to another document whose constructors are not this realm's.
 */
export const getEventElement = (event: Event): Element | null => {
  const target = event.target
  return target && 'tagName' in target ? (target as Element) : null
}

const SCROLLABLE_OVERFLOW_Y = new Set(['auto', 'scroll', 'overlay'])

/**
 * Whether this element actually scrolls, as opposed to merely overflowing its
 * box. Resolved against the element's own view so it stays correct in a
 * popout, where the global `window` belongs to a different document.
 */
export const isScrollableElement = (element: Element): boolean => {
  const view = element.ownerDocument.defaultView
  const overflowY = view?.getComputedStyle(element).overflowY
  return overflowY !== undefined && SCROLLABLE_OVERFLOW_Y.has(overflowY)
}
