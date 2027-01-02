import type { Extension } from '@codemirror/state'
import { EditorView, tooltips } from '@codemirror/view'
import { enterTopLayer } from '@topos/ui'

/**
 * Show the editor's own pop-ups (completions) in front of everything. In a
 * whiteboard card they would sit in the card: cut off at the board's edge,
 * under its toolbar and scaled with it. CodeMirror still places them. One
 * per editor: it holds the element they are in.
 */
export function tooltipsInFront(): Extension {
  const layer = document.createElement('div')
  let open = false
  return [
    // placed by where `layer` is: as `fixed`, CodeMirror takes them in Safari for misplaced and moves them
    tooltips({ parent: layer, position: 'absolute' }),
    EditorView.updateListener.of(({ view }) => {
      const wanted = layer.querySelector('.cm-tooltip') !== null
      if (wanted === open) return
      open = wanted
      if (!open) return layer.hidePopover()
      view.dom.append(layer)
      enterTopLayer(layer)
    }),
  ]
}
