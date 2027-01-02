import type { EditorView } from '@codemirror/view'
import { enterTopLayer } from '@topos/ui'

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
 * A layer in front of everything for what floats at a place in `view`. Its
 * children are placed in viewport coordinates, and again whenever `moved` says
 * that the text is elsewhere on screen. It is an element of the editor, not of
 * `layerRoot`: the editor of a card takes the focus moving out of it for
 * having been left.
 */
export function openLayer(view: EditorView, name: string, moved: () => void): { element: HTMLElement; close(): void } {
  const doc = view.dom.ownerDocument
  const element = doc.createElement('div')
  element.className = 'topos-writing-layer'
  element.dataset.layer = name
  // what is pressed here is not meant for the board or the page the editor is in, but for the application's own keys
  const keep = (event: Event) => {
    if (event instanceof KeyboardEvent && (event.metaKey || event.ctrlKey)) return
    event.stopPropagation()
  }
  for (const type of KEPT_INSIDE) element.addEventListener(type, keep)
  view.dom.append(element)
  enterTopLayer(element)
  // by the frame: a whiteboard moves its cards without a scroll or a resize
  const where = () => {
    const { left, top, width, height } = view.scrollDOM.getBoundingClientRect()
    return [left, top, width, height, view.scrollDOM.scrollLeft, view.scrollDOM.scrollTop, innerWidth, innerHeight].join()
  }
  let last = where()
  let frame = requestAnimationFrame(function watch() {
    frame = requestAnimationFrame(watch)
    const now = where()
    if (now === last) return
    last = now
    moved()
  })
  return {
    element,
    close: () => {
      cancelAnimationFrame(frame)
      element.remove()
    },
  }
}
