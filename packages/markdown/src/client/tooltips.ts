import { EditorView } from '@codemirror/view'
import { enterTopLayer } from '@topos/ui'

/**
 * Show the editor's own pop-ups (completions) in front of everything. In a
 * whiteboard card they would sit in the card: cut off at the board's edge,
 * under its toolbar and scaled with it. CodeMirror places them as before.
 */
export const tooltipsInFront = EditorView.updateListener.of(({ view }) => {
  for (const tooltip of view.dom.querySelectorAll<HTMLElement>('.cm-tooltip:not([popover])')) enterTopLayer(tooltip)
})
