import type { EditorView } from '@codemirror/view'
import type { Context } from '@topos/cordis'
import { addressAround, parseAddress } from '@topos/core/client'
import { fileAt, type NoteSelection } from '../../platform/app.ts'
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

/** Dragging over a text says so at every character; the chat needs where it ends up. */
const SELECTION_SETTLES = 150

/**
 * Follow the selection in the note `current` names. Moving on to another
 * place, such as the chat, leaves it as it was.
 */
export function followSelection(
  ctx: Context,
  current: () => string | null,
  listener: (selection: NoteSelection | null) => void,
): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined
  const read = () => {
    const path = current()
    const editor = editorOf(ctx, path)
    if (path === null || !editor?.hasFocus) return
    const { doc, selection } = editor.state
    const { from, to } = selection.main
    const content = doc.sliceString(from, to)
    listener(content.trim() ? { file: fileAt(path), content, startLine: doc.lineAt(from).number, endLine: doc.lineAt(to).number } : null)
  }
  const settle = () => {
    clearTimeout(timer)
    timer = setTimeout(read, SELECTION_SETTLES)
  }
  document.addEventListener('selectionchange', settle)
  return () => {
    clearTimeout(timer)
    document.removeEventListener('selectionchange', settle)
  }
}
