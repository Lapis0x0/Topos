import { EditorSelection, Prec, type Extension } from '@codemirror/state'
import { EditorView, keymap, ViewPlugin } from '@codemirror/view'
import type { Context } from '@topos/cordis'
import { inCode } from '../editors.ts'
import { displayField, setDisplay, SUGGESTION, type CandidateStatus } from './display.ts'
import { escapeGenerated } from './escape.ts'

/** A text offered at the caret, in gray, while it is being written and until the person takes it or goes on without it. */
export interface Suggestion {
  readonly view: EditorView
  readonly at: number
  /** An accepted text takes the place of what is between here and the caret. */
  readonly from: number
  readonly request: AbortController
  candidates: { text: string; status: CandidateStatus }[]
  selected: number
  marked: boolean
  readonly waiting?: string
  /** Whether the editor scrolls to keep the text in sight: until the person scrolls it. */
  followed: boolean
  /** Where that left it. */
  scrolled?: number
}

/** Left free under the text and over the line it is at. */
const MARGIN = 16

/**
 * What is offered at the caret, one thing at a time in the whole app: the
 * completions and the continued writing of Quick Ask share the gray text and
 * its keys. Moving the caret, selecting, typing or leaving the editor takes it
 * away and stops what was writing it.
 */
export class Suggestions {
  private current?: Suggestion

  constructor(private readonly ctx: Context) {}

  get active(): Suggestion | undefined {
    return this.current
  }

  offer(view: EditorView, options: { from?: number; candidates: number; waiting?: string }): Suggestion {
    this.dismiss()
    const at = view.state.selection.main.head
    const suggestion: Suggestion = {
      view,
      at,
      from: options.from ?? at,
      request: new AbortController(),
      candidates: Array.from({ length: options.candidates }, (_, index) => ({ text: '', status: index === 0 ? 'generating' : 'pending' })),
      selected: 0,
      marked: false,
      waiting: options.waiting,
      followed: true,
    }
    this.current = suggestion
    this.show(suggestion)
    return suggestion
  }

  /** Put the texts received so far; those before the last one are complete. */
  update(suggestion: Suggestion, texts: readonly string[]): void {
    if (suggestion !== this.current) return
    suggestion.candidates = suggestion.candidates.map((_, index) => ({
      text: texts[index] ?? '',
      status: index >= texts.length ? 'pending' : index < texts.length - 1 ? 'complete' : 'generating',
    }))
    this.show(suggestion)
  }

  /** Nothing more is coming. */
  finish(suggestion: Suggestion, interrupted = false): void {
    if (suggestion !== this.current) return
    for (const candidate of suggestion.candidates)
      if (candidate.status !== 'complete')
        candidate.status = candidate.status === 'generating' && candidate.text && !interrupted ? 'complete' : 'interrupted'
    if (suggestion.candidates.every(({ text }) => !text)) return void this.dismiss()
    this.show(suggestion)
  }

  /** Take it away, and stop writing it. Returns whether there was one. */
  dismiss(view?: EditorView): boolean {
    const suggestion = this.current
    if (!suggestion || (view && suggestion.view !== view)) return false
    this.current = undefined
    suggestion.request.abort()
    if (suggestion.view.state.field(displayField, false)?.size) suggestion.view.dispatch({ effects: setDisplay.of(null) })
    return true
  }

  accept(view: EditorView): boolean {
    const suggestion = this.current
    const text = suggestion?.candidates[suggestion.selected]?.text
    if (!suggestion || suggestion.view !== view || !text) return false
    this.current = undefined
    suggestion.request.abort()
    const insert = view.state.toText(inCode(view, suggestion.at) ? text : escapeGenerated(text))
    view.dispatch({
      changes: { from: suggestion.from, to: suggestion.at, insert },
      selection: EditorSelection.cursor(suggestion.from + insert.length),
      scrollIntoView: true,
      userEvent: 'input.complete',
    })
    return true
  }

  move(view: EditorView, step: 1 | -1): boolean {
    const suggestion = this.current
    if (!suggestion || suggestion.view !== view || suggestion.candidates.length < 2) return false
    const ready = suggestion.candidates.flatMap(({ text }, index) => (text ? [index] : []))
    if (ready.length < 2) return true
    suggestion.selected = ready[(ready.indexOf(suggestion.selected) + step + ready.length) % ready.length]!
    suggestion.marked = true
    this.show(suggestion)
    return true
  }

  extension(): Extension {
    return [
      displayField,
      EditorView.updateListener.of((update) => {
        if (this.current?.view !== update.view) return
        const { main } = update.state.selection
        if (update.docChanged || !main.empty || main.head !== this.current.at || (update.focusChanged && !update.view.hasFocus))
          this.dismiss()
      }),
      // gone with its editor: nothing left to take the text
      ViewPlugin.define((view) => ({
        destroy: () => {
          if (this.current?.view !== view) return
          this.current.request.abort()
          this.current = undefined
        },
      })),
      Prec.highest(keymap.of([{ any: (view, event) => this.handleKey(view, event) }])),
    ]
  }

  private handleKey(view: EditorView, event: KeyboardEvent): boolean {
    if (this.current?.view !== view || event.isComposing || event.metaKey || event.ctrlKey || event.altKey) return false
    const handled = this.runKey(view, event)
    // not for what is around the editor either: Escape would close the card it is in
    if (handled) event.stopPropagation()
    return handled
  }

  private runKey(view: EditorView, { key, shiftKey, repeat }: KeyboardEvent): boolean {
    // held down, the key that asked would take the answer away again
    if (key === 'Tab' && repeat) return true
    if (shiftKey) return key === 'Tab' && this.dismiss(view)
    if (key === 'Tab') return this.accept(view)
    if (key === 'ArrowUp') return this.move(view, -1)
    if (key === 'ArrowDown') return this.move(view, 1)
    return (key === 'Escape' || key === 'Backspace') && this.dismiss(view)
  }

  private show(suggestion: Suggestion): void {
    const { view, at, candidates, selected, marked, waiting } = suggestion
    const ready = candidates.filter(({ text }) => text)
    const several = candidates.length > 1
    view.dispatch({
      effects: setDisplay.of({
        at,
        text: candidates[selected]!.text,
        statuses: several ? candidates.map(({ status }) => status) : [],
        selected,
        marked,
        waiting,
        hint:
          several && ready.length > 1
            ? this.ctx.i18n.t('writing.completion.switch', { index: ready.indexOf(candidates[selected]!) + 1, count: ready.length })
            : undefined,
      }),
    })
    this.follow(suggestion)
  }

  /** Scroll as far as the text reaches below the editor, while the line it is at stays in sight. */
  private follow(suggestion: Suggestion): void {
    const { view, at } = suggestion
    view.requestMeasure({
      key: this,
      read: () => {
        const text = view.dom.querySelector(`.${SUGGESTION}`)?.getBoundingClientRect()
        const line = view.coordsAtPos(at, -1)
        const { top, bottom } = view.scrollDOM.getBoundingClientRect()
        return text && line ? Math.min(text.bottom + MARGIN - bottom, line.top - MARGIN - top) / view.scaleY : 0
      },
      write: (by) => {
        const { scrollDOM } = view
        if (Math.abs(scrollDOM.scrollTop - (suggestion.scrolled ?? scrollDOM.scrollTop)) > 1) suggestion.followed = false
        if (suggestion !== this.current || !suggestion.followed) return
        if (by > 0) scrollDOM.scrollTop += by
        suggestion.scrolled = scrollDOM.scrollTop
      },
    })
  }
}
