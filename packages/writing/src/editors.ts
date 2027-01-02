import type {} from '@topos/markdown/client'
import { syntaxTree } from '@codemirror/language'
import type { EditorView } from '@codemirror/view'
import type { Context } from '@topos/cordis'
import { addressAround, basename } from '@topos/core/client'
import { editorConfigOf } from '@topos/markdown-editor'

/** The vault path of the file the text in `view` belongs to: the note, or the board of a text card. */
export const pathOf = (view: EditorView) => editorConfigOf(view.state).docPath?.replace(/^\//, '') ?? ''

/** Its name, as the person knows it. */
export const titleOf = (view: EditorView) => basename(pathOf(view)).replace(/\.[^.]+$/, '')

/** Whether the whole of `view` is the note at its path, so that lines in it are lines of the file. */
export const showsNote = (view: EditorView) => pathOf(view).endsWith('.md')

/** Whether the place is code, where text is taken as it is. */
export function inCode(view: EditorView, at: number): boolean {
  for (let node = syntaxTree(view.state).resolveInner(at, -1); node.parent; node = node.parent)
    if (/Code|Math|Frontmatter/.test(node.name)) return true
  return false
}

/** The editor used last, if it is still there. */
export function activeEditor(ctx: Context): EditorView | undefined {
  const view = ctx.markdown.activeEditor
  return view?.dom.isConnected && addressAround(view.dom) !== undefined ? view : undefined
}
