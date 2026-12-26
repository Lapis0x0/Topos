import { foldEffect, foldedRanges, unfoldEffect } from '@codemirror/language'
import type { EditorState, Range, Text } from '@codemirror/state'
import { Decoration, ViewPlugin, type DecorationSet, type EditorView, type ViewUpdate } from '@codemirror/view'
import { editorConfigOf } from '@topos/markdown-editor'
import type { MarkdownSyntax } from '@topos/markdown/client'

/** A callout that folds: `> [!note]- Title` starts folded, `> [!note]+ Title` open. */
export interface FoldableCallout {
  /** Start of its first line. */
  line: number
  /** What folding hides: from the end of the first line to the end of the callout. */
  from: number
  to: number
  /** Whether it starts folded. */
  closed: boolean
}

const HEADER = /^ {0,3}> ?\[![^\]\s]+\]([-+])(?:\s|$)/
const QUOTED = /^ {0,3}>/
const FENCE = /^ {0,3}(`{3,}|~{3,})/

/** Every folding callout of a document that has something to fold, top to bottom. Nested ones are part of the outer one. */
export function foldableCallouts(doc: Text): FoldableCallout[] {
  const found: FoldableCallout[] = []
  let open: FoldableCallout | undefined
  let quoted = false
  let fence: string | undefined
  let at = 0
  for (const line of doc.iterLines()) {
    const end = at + line.length
    const mark = FENCE.exec(line)?.[1]
    if (fence !== undefined) {
      if (mark?.startsWith(fence) && line.trim() === mark) fence = undefined
    } else if (mark) fence = mark
    const inQuote = fence === undefined && QUOTED.test(line)
    if (!inQuote) open = undefined
    else if (open) open.to = end
    else if (!quoted) {
      const header = HEADER.exec(line)
      if (header) found.push((open = { line: at, from: end, to: end, closed: header[1] === '-' }))
    }
    quoted = inQuote
    at = end + 1
  }
  return found.filter((callout) => callout.to > callout.from)
}

function isFolded(state: EditorState, callout: FoldableCallout): boolean {
  let folded = false
  foldedRanges(state).between(callout.from, callout.to, (from, to) => {
    if (from === callout.from && to === callout.to) folded = true
  })
  return folded
}

const marks = {
  open: Decoration.line({ class: 'topos-callout-foldable' }),
  folded: Decoration.line({ class: 'topos-callout-foldable', attributes: { 'data-folded': '' } }),
}

const folding = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet
    private callouts: FoldableCallout[]
    private start?: ReturnType<typeof setTimeout>

    constructor(private view: EditorView) {
      this.callouts = foldableCallouts(view.state.doc)
      this.decorations = this.draw(view.state)
      // the drawn title is a widget, whose events the editor does not pass on to plugins
      view.contentDOM.addEventListener('mousedown', this.press, true)
      // a view cannot change its state while it is being made
      if (this.callouts.some((callout) => callout.closed)) this.start = setTimeout(() => this.foldClosed(view))
    }

    /** Fold the ones written to start folded, but not one the caret was left in. */
    private foldClosed(view: EditorView) {
      const { head } = view.state.selection.main
      const effects = this.callouts
        .filter((callout) => callout.closed && !(head >= callout.line && head <= callout.to) && !isFolded(view.state, callout))
        .map(({ from, to }) => foldEffect.of({ from, to }))
      if (effects.length > 0) view.dispatch({ effects })
    }

    update(update: ViewUpdate) {
      if (update.docChanged) this.callouts = foldableCallouts(update.state.doc)
      if (update.docChanged || foldedRanges(update.startState) !== foldedRanges(update.state)) this.decorations = this.draw(update.state)
    }

    destroy() {
      clearTimeout(this.start)
      this.view.contentDOM.removeEventListener('mousedown', this.press, true)
    }

    /** The drawn title folds. With the caret in its line it is source, and a click places the caret. */
    private press = (event: MouseEvent) => {
      if (event.button !== 0 || editorConfigOf(this.view.state).mode === 'source') return
      const title = (event.target as Element | null)?.closest?.('.topos-callout-foldable .om-callout-h')
      if (!title || !this.toggle(this.view, this.view.posAtDOM(title))) return
      event.preventDefault()
      event.stopPropagation()
    }

    private toggle(view: EditorView, position: number): boolean {
      const line = view.state.doc.lineAt(position).from
      const callout = this.callouts.find((candidate) => candidate.line === line)
      if (!callout) return false
      const { from, to } = callout
      view.dispatch({ effects: (isFolded(view.state, callout) ? unfoldEffect : foldEffect).of({ from, to }) })
      return true
    }

    private draw(state: EditorState): DecorationSet {
      const ranges: Range<Decoration>[] = this.callouts.map((callout) =>
        (isFolded(state, callout) ? marks.folded : marks.open).range(callout.line),
      )
      return Decoration.set(ranges)
    }
  },
  { decorations: (plugin) => plugin.decorations },
)

/** Obsidian's folding callouts. The callouts themselves are drawn by the editor. */
export const calloutFoldSyntax: MarkdownSyntax = { id: 'obsidian.calloutFold', extensions: folding }
