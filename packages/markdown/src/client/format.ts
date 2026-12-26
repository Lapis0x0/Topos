import type { Context } from '@topos/cordis'
import { closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete'
import { EditorSelection, EditorState } from '@codemirror/state'
import { keymap, type Command, type EditorView } from '@codemirror/view'
import { matchesHotkey } from '@topos/core/client'
import { toggleBold, toggleInlineCode, toggleItalic, toggleStrikethrough, type MarkdownSyntax } from '@topos/markdown-editor'

/** Make the selection the text of a link, with the caret where its target goes. */
export const insertLink: Command = (view) => {
  if (view.state.readOnly) return false
  view.dispatch(
    view.state.changeByRange((range) => {
      const text = view.state.sliceDoc(range.from, range.to)
      return {
        changes: { from: range.from, to: range.to, insert: `[${text}]()` },
        // without a text yet, that comes first
        range: EditorSelection.cursor(text ? range.to + 3 : range.from + 1),
      }
    }),
    { scrollIntoView: true, userEvent: 'input' },
  )
  return true
}

const FORMATS: readonly { id: string; hotkey?: string; command: Command }[] = [
  { id: 'format.bold', hotkey: 'Mod+B', command: toggleBold },
  { id: 'format.italic', hotkey: 'Mod+I', command: toggleItalic },
  { id: 'format.strikethrough', hotkey: 'Mod+Shift+X', command: toggleStrikethrough },
  { id: 'format.code', command: toggleInlineCode },
  { id: 'format.link', hotkey: 'Mod+K', command: insertLink },
]

/** Run the format a key is bound to in `view`. The editor asks before its own keys, some of which are the same. */
export function handleFormatKey(ctx: Context, view: EditorView, event: KeyboardEvent): boolean {
  for (const format of FORMATS) {
    const action = ctx.actions.get(format.id)
    const hotkey = action && ctx.actions.hotkeyOf(action)
    if (hotkey && matchesHotkey(event, hotkey)) return format.command(view)
  }
  return false
}

/** Brackets and quotes come in pairs, and go around a selection. */
const brackets: MarkdownSyntax = {
  id: 'markdown.brackets',
  extensions: [
    EditorState.languageData.of(() => [{ closeBrackets: { brackets: ['(', '[', '{', '"'] } }]),
    closeBrackets(),
    keymap.of(closeBracketsKeymap),
  ],
}

/** The formats as actions, so the palette lists them and their keys can be changed. */
export function markdownFormats(ctx: Context) {
  /** The editor used last, unless the person is typing somewhere else now. */
  const editor = () => {
    const view = ctx.markdown.activeEditor
    if (!view?.dom.isConnected) return undefined
    const field = document.activeElement?.closest('input, textarea, [contenteditable="true"]')
    return field && !view.dom.contains(field) && !field.closest('dialog') ? undefined : view
  }
  for (const { id, hotkey, command } of FORMATS) {
    ctx.actions.register({
      id,
      title: () => ctx.i18n.t(`markdown.${id}`),
      group: 'edit',
      hotkey,
      available: () => editor() !== undefined,
      run: () => {
        const view = editor()
        if (!view) return
        view.focus()
        command(view)
      },
    })
  }
  ctx.markdown.registerSyntax(brackets)
}
markdownFormats.inject = ['actions', 'i18n', 'markdown']
