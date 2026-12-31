import type { EditorView } from '@codemirror/view'
import type { Context } from '@topos/cordis'
import { addressAround, parseAddress } from '@topos/core/client'
import type { CurrentFileViewState } from '../../types/mentionable.ts'

/** The editor last in use, when it shows the note at `path`. */
export function editorOf(ctx: Context, path: string | null): EditorView | undefined {
  const editor = ctx.markdown.activeEditor
  const address = editor?.dom.isConnected && addressAround(editor.dom)
  if (!address || path === null) return undefined
  const target = parseAddress(address)
  return target.scheme === 'path' && target.path === path ? editor : undefined
}

/** What of the note the person sees, and where the cursor is; lines count from 1. */
export function noteViewState(ctx: Context, path: string | null): CurrentFileViewState | undefined {
  const editor = editorOf(ctx, path)
  if (!editor) return undefined
  const { doc, selection } = editor.state
  const { top, bottom } = editor.scrollDOM.getBoundingClientRect()
  const lineAt = (y: number) => doc.lineAt(editor.lineBlockAtHeight(y - editor.documentTop).from).number
  return {
    kind: 'markdown-edit',
    visibleStartLine: lineAt(top),
    visibleEndLine: lineAt(bottom),
    cursorLine: doc.lineAt(selection.main.head).number,
    totalLines: doc.lines,
  }
}
