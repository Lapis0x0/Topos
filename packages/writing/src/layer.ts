import type { EditorView } from '@codemirror/view'

const KEPT_INSIDE = [
  'keydown',
  'keyup',
  'pointerdown',
  'pointerup',
  'mousedown',
  'mouseup',
  'click',
  'dblclick',
  'wheel',
  'contextmenu',
  'copy',
  'cut',
  'paste',
  'dragstart',
] as const

/**
 * A layer over the window for what floats at a place in `view`. Its children
 * are placed in viewport coordinates. It is a popover, so nothing clips or
 * scales it, and yet an element of the editor, so that the editor of a card
 * does not take the focus moving into it for having been left.
 */
export function openLayer(view: EditorView, name: string): { element: HTMLElement; close(): void } {
  const doc = view.dom.ownerDocument
  const element = doc.createElement('div')
  element.className = 'topos-writing-layer'
  element.dataset.layer = name
  element.popover = 'manual'
  // what is pressed here is not meant for the board or the page the editor is in, but for the application's own keys
  const keep = (event: Event) => {
    if (event instanceof KeyboardEvent && (event.metaKey || event.ctrlKey)) return
    event.stopPropagation()
  }
  for (const type of KEPT_INSIDE) element.addEventListener(type, keep)
  view.dom.append(element)
  element.showPopover?.()
  return {
    element,
    close: () => element.remove(),
  }
}
