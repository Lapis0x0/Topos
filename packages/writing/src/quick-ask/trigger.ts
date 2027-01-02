import type { Extension } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import type { Context } from '@topos/cordis'
import { readConfig } from '../config.ts'
import { inCode } from '../editors.ts'

/** Typing the trigger (`@`) on an empty line opens Quick Ask there instead. */
export function quickAskTrigger(ctx: Context, open: (view: EditorView) => void): Extension {
  return EditorView.domEventHandlers({
    beforeinput(event, view) {
      const { quickAskEnabled, quickAskTrigger } = readConfig(ctx)
      const { state } = view
      const { main } = state.selection
      if (!quickAskEnabled || event.inputType !== 'insertText' || event.isComposing || view.composing || !main.empty || state.readOnly)
        return false
      const line = state.doc.lineAt(main.head)
      if (main.head !== line.to || line.text + (event.data ?? '') !== quickAskTrigger || inCode(view, main.head)) return false
      event.preventDefault()
      // the part of a longer trigger that is already there
      if (line.length > 0) view.dispatch({ changes: { from: line.from, to: line.to }, userEvent: 'delete' })
      open(view)
      return true
    },
  })
}
