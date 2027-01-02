import type { EditorView } from '@codemirror/view'
import type { Context } from '@topos/cordis'
import { mountRendered } from '@topos/markdown/client'
import { editorConfigOf } from '@topos/markdown-editor'
import { pathOf } from '../editors.ts'
import type { Rect } from './surface.ts'

/**
 * Show a rewritten text where it would go: drawn as Markdown if that is how
 * the editor shows the rest, else as its source. `whole` is for a text that
 * stands in place of whole lines. Returns a cleanup.
 */
export function drawCandidate(ctx: Context, dom: HTMLElement, view: EditorView, text: string, whole: boolean): () => void {
  if (editorConfigOf(view.state).mode === 'source') {
    dom.textContent = text
    return () => {}
  }
  const clean = mountRendered(ctx, dom, text, { sourcePath: pathOf(view), embedChain: [] }, { breaks: true })
  if (!whole) {
    // one paragraph goes on in the line it is in; anything more keeps its own shape
    const only = dom.children.length === 1 && dom.firstElementChild!.tagName === 'P' ? dom.firstElementChild! : null
    if (only) {
      dom.replaceChildren(...only.childNodes)
    }
  }
  return clean
}

/** The rectangles of the text in `element`, one for each run. Not those of the boxes around it, which are wider. */
export function textRects(element: HTMLElement, base: { left: number; top: number }): Rect[] {
  const doc = element.ownerDocument
  const walker = doc.createTreeWalker(element, 4 /* text */)
  const rects: Rect[] = []
  const range = doc.createRange()
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.textContent?.trim()) continue
    range.selectNodeContents(node)
    for (const { left, top, width, height } of range.getClientRects())
      rects.push({ left: left - base.left, top: top - base.top, width, height })
  }
  return rects
}
