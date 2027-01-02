import type { EditorView } from '@codemirror/view'
import { pathOf } from '../editors.ts'
import { cellRange, tableSelection } from './table.ts'

/** What the person selected, as it was when they did. */
export interface Picked {
  view: EditorView
  path: string
  content: string
  /** Where it is in the text. For something drawn as a block, such as a table, the place of that block. */
  from: number
  to: number
  /** Lines of the text, from 1. */
  startLine: number
  endLine: number
  /** Whether `from` to `to` is exactly the content and may be changed. */
  editable: boolean
}

/** What is selected in `view`: in its text, or in something it draws in place of text. */
export function pick(view: EditorView): Picked | null {
  const inBlock = pickInBlock(view)
  if (inBlock !== undefined) return inBlock
  const { state } = view
  const { main } = state.selection
  const text = state.sliceDoc(main.from, main.to)
  if (!text.trim()) return null
  const from = main.from + text.length - text.trimStart().length
  const to = main.from + text.trimEnd().length
  return {
    view,
    path: pathOf(view),
    content: text.trim(),
    from,
    to,
    startLine: state.doc.lineAt(from).number,
    endLine: state.doc.lineAt(to).number,
    editable: !state.readOnly,
  }
}

/** A selection inside a drawn block, whose text CodeMirror knows nothing of. Undefined when it is not in one. */
function pickInBlock(view: EditorView): Picked | null | undefined {
  const selection = view.dom.ownerDocument.getSelection()
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return undefined
  const range = selection.getRangeAt(0)
  const around = range.commonAncestorContainer
  const element = around instanceof Element ? around : around.parentElement
  if (!element || !view.contentDOM.contains(element)) return undefined
  const table = element.closest<HTMLTableElement>('table')
  const block = table ?? element.closest<HTMLElement>('.om-part-editor, [contenteditable="false"]:not(.cm-content)')
  if (!block || !view.contentDOM.contains(block)) return undefined
  const text = selection.toString().trim()
  if (!text) return null
  const { doc } = view.state
  const from = view.posAtDOM(block)
  const line = doc.lineAt(from).number
  const cells = table && cellRange(table, range)
  // part of one cell stands for itself; more than that needs its headers
  const whole = cells && (cells.startRow !== cells.endRow || cells.startColumn !== cells.endColumn || text === cellText(range))
  const found = whole ? tableSelection(doc.toString().split('\n'), line, cells) : null
  const startLine = found?.startLine ?? (cells ? line + (cells.startRow && cells.startRow + 1) : line)
  return {
    view,
    path: pathOf(view),
    content: found?.content ?? text,
    from,
    to: from,
    startLine,
    endLine: found?.endLine ?? startLine,
    editable: false,
  }
}

const cellText = (range: Range) => {
  const element = range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement
  return element?.closest('td, th')?.textContent?.trim()
}

/** Where the last line of it ends on screen, or null while that is out of sight. */
export function endOf(picked: Picked): { left: number; right: number; top: number; bottom: number } | null {
  const { view } = picked
  let rect: { left: number; right: number; top: number; bottom: number } | null | undefined
  if (picked.to > picked.from) rect = view.coordsAtPos(picked.to, -1)
  else {
    const selection = view.dom.ownerDocument.getSelection()
    if (selection?.rangeCount)
      rect = [...selection.getRangeAt(0).getClientRects()].filter(({ width, height }) => width > 0 && height > 0).at(-1)
  }
  if (!rect) return null
  const shown = view.scrollDOM.getBoundingClientRect()
  return rect.bottom > shown.top && rect.top < shown.bottom ? rect : null
}
