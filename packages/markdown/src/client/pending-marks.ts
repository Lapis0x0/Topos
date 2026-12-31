import { Chunk } from '@codemirror/merge'
import { invertedEffects } from '@codemirror/commands'
import {
  Annotation,
  ChangeSet,
  StateEffect,
  StateField,
  Transaction,
  type ChangeSpec,
  type EditorState,
  type Extension,
  type Range,
  Facet,
  Text,
} from '@codemirror/state'
import { Decoration, EditorView, WidgetType, type DecorationSet } from '@codemirror/view'
import { renderedBlockAt } from '@topos/markdown-editor'

export interface PendingMarkLabels {
  keep: string
  undo: string
  /** Which of the changes one is. */
  place(index: number, count: number): string
}

export interface PendingMarksOptions {
  labels(): PendingMarkLabels
  /** The person kept, took back or wrote something: this is the text before what is still pending, null when nothing is. */
  onChange(original: Text | null): void
}

/** The text before the pending changes, or null for none. Given from outside, or by keeping and taking back. */
export const setOriginal = StateEffect.define<Text | null>()
/** On a `setOriginal` that tells the editor what is known outside. */
export const fromOutside = Annotation.define<boolean>()

interface Pending {
  original: Text | null
  /** Where the text differs from it, by whole lines: A is the original, B the text now. */
  chunks: readonly Chunk[]
  marks: DecorationSet
}

/** Long enough for a rewritten note, short enough to follow the typing. */
const DIFF = { scanLimit: 500, timeout: 50 }

const NONE: Pending = { original: null, chunks: [], marks: Decoration.none }

const NEWLINE = Text.of(['', ''])

/** Where two texts differ, by whole lines: each with a line break after its last line too, so that a line added below it does not change it. */
const differences = (original: Text, now: Text) => Chunk.build(original.append(NEWLINE), now.append(NEWLINE), DIFF)

/** The change that puts the lines `source` where the lines `from`–`to` of `text` are, in the terms of `differences`. */
function replaceLines(text: Text, from: number, to: number, source: Text) {
  if (to <= text.length) return { from, to, insert: source }
  // up to the end, where the last line break is not there: the one before the lines goes or comes with them
  const insert = source.length > 0 ? source.slice(0, source.length - 1) : source
  if (from === 0) return { from, to: text.length, insert }
  return { from: from - 1, to: text.length, insert: source.length > 0 ? NEWLINE.append(insert) : insert }
}

const linesOf = (text: Text, from: number, to: number) => text.append(NEWLINE).slice(from, to)

/** What the person wrote outside the marked lines belongs in the original too: the agent did not write it. */
function withWritten({ original, chunks }: Pending, changes: ChangeSet): Text {
  const written: ChangeSpec[] = []
  changes.iterChanges((from, to, _fromB, _toB, insert) => {
    let shift = 0
    for (const chunk of chunks) {
      if (from <= chunk.endB && to >= chunk.fromB) return
      if (chunk.fromB < from) shift = chunk.toA - chunk.toB
    }
    if (to + shift <= original!.length) written.push({ from: from + shift, to: to + shift, insert })
  })
  return ChangeSet.of(written, original!.length).apply(original!)
}

class RemovedLines extends WidgetType {
  constructor(
    private readonly text: string,
    private readonly gone: readonly (readonly [number, number])[],
  ) {
    super()
  }

  override eq(other: RemovedLines): boolean {
    return other.text === this.text && String(other.gone) === String(this.gone)
  }

  toDOM(): HTMLElement {
    const root = document.createElement('div')
    root.className = 'topos-markdown-pending-removed'
    let at = 0
    const add = (to: number, tag?: string) => {
      if (to <= at) return
      const piece = this.text.slice(at, to)
      root.append(tag ? Object.assign(document.createElement(tag), { textContent: piece }) : piece)
      at = to
    }
    for (const [from, to] of this.gone) {
      add(from)
      add(to, 'del')
    }
    add(this.text.length)
    return root
  }
}

class Choice extends WidgetType {
  constructor(
    private readonly index: number,
    private readonly count: number,
    private readonly labels: PendingMarkLabels,
  ) {
    super()
  }

  override eq(other: Choice): boolean {
    return other.index === this.index && other.count === this.count && other.labels.keep === this.labels.keep
  }

  toDOM(view: EditorView): HTMLElement {
    const root = document.createElement('div')
    root.className = 'topos-markdown-pending-choice'
    const button = (label: string, variant: string, run: () => void) => {
      const element = document.createElement('button')
      element.type = 'button'
      element.className = 'topos-button'
      element.dataset.size = 'sm'
      element.dataset.variant = variant
      element.textContent = label
      // the caret stays where it is
      element.addEventListener('mousedown', (event) => event.preventDefault())
      element.addEventListener('click', run)
      root.append(element)
    }
    button(this.labels.keep, 'primary', () => keepChange(view, this.index))
    button(this.labels.undo, 'default', () => undoChange(view, this.index))
    const place = document.createElement('span')
    place.textContent = this.labels.place(this.index + 1, this.count)
    root.append(place)
    return root
  }
}

const labelsOf = Facet.define<() => PendingMarkLabels, () => PendingMarkLabels>({ combine: ([labels]) => labels! })

const added = Decoration.line({ class: 'topos-markdown-pending-added' })
const addedText = Decoration.mark({ class: 'topos-markdown-pending-added-text' })

function draw(state: EditorState, original: Text, chunks: readonly Chunk[], labels: PendingMarkLabels): DecorationSet {
  const marks: Range<Decoration>[] = []
  const { doc } = state
  chunks.forEach((chunk, index) => {
    const written = chunk.fromB < chunk.toB
    const removed = original.sliceString(chunk.fromA, chunk.endA)
    // a line changed here and there shows where
    const inLine = written && removed !== '' && chunk.precise
    const start = Math.min(chunk.fromB, doc.length)
    const end = Math.min(chunk.endB, doc.length)
    // lines gone from the end have none after them to be put before
    const side = chunk.fromB > doc.length ? 1 : -1
    // what is drawn in place of the lines, such as a table, has these around it, not inside
    const above = side > 0 ? doc.length : doc.lineAt(renderedBlockAt(state, start)?.from ?? start).from
    if (removed !== '') {
      const gone = inLine ? chunk.changes.map(({ fromA, toA }) => [fromA, toA] as const) : []
      marks.push(Decoration.widget({ widget: new RemovedLines(removed, gone), block: true, side }).range(above))
    }
    if (written) {
      for (let line = doc.lineAt(start); ; line = doc.line(line.number + 1)) {
        marks.push(added.range(line.from))
        if (line.to >= end || line.number === doc.lines) break
      }
      for (const { fromB, toB } of inLine ? chunk.changes : []) {
        const to = Math.min(start + toB, doc.length)
        if (start + fromB < to) marks.push(addedText.range(start + fromB, to))
      }
    }
    const choice = Decoration.widget({
      widget: new Choice(index, chunks.length, labels),
      block: true,
      side: written ? 1 : side,
    })
    marks.push(choice.range(written ? doc.lineAt(renderedBlockAt(state, end)?.to ?? end).to : above))
  })
  return Decoration.set(marks, true)
}

const field = StateField.define<Pending>({
  create: () => NONE,
  update(value, tr) {
    let { original } = value
    const given = tr.effects.find((effect) => effect.is(setOriginal))
    if (given) original = given.value
    else if (original && tr.docChanged && tr.annotation(Transaction.userEvent)) original = withWritten(value, tr.changes)
    if (!original) return value.original ? NONE : value
    const changed = original !== value.original || tr.docChanged
    const chunks = changed ? differences(original, tr.state.doc) : value.chunks
    // written back to what it was: nothing is left to look at. Until the change itself is here, there is only nothing to see.
    if (chunks.length === 0 && value.chunks.length > 0 && !tr.annotation(fromOutside)) return NONE
    return { original, chunks, marks: draw(tr.state, original, chunks, tr.state.facet(labelsOf)()) }
  },
  provide: (self) => EditorView.decorations.from(self, ({ marks }) => marks),
})

/** Marks what is pending in the text, with a choice at each place. */
export function pendingMarks({ labels, onChange }: PendingMarksOptions): Extension {
  return [
    field,
    labelsOf.of(labels),
    // taking back what was kept, or the other way around, is an undo like any other
    invertedEffects.of((tr) =>
      tr.effects.some((effect) => effect.is(setOriginal)) && !tr.annotation(fromOutside)
        ? [setOriginal.of(tr.startState.field(field).original)]
        : [],
    ),
    EditorView.updateListener.of(({ startState, state, transactions }) => {
      const { original } = state.field(field)
      if (original !== startState.field(field).original && !transactions.some((tr) => tr.annotation(fromOutside))) onChange(original)
    }),
  ]
}

/** Tell the editor what is pending, as known outside. */
export function showPending(view: EditorView, text: string | null): void {
  const known = view.state.field(field).original
  const original = text === null ? null : Text.of(text.split('\n'))
  if (original === known || (original && known?.eq(original))) return
  view.dispatch({ effects: setOriginal.of(original), annotations: [fromOutside.of(true), Transaction.addToHistory.of(false)] })
}

export function keepChange(view: EditorView, index: number): void {
  const { original, chunks } = view.state.field(field)
  const chunk = chunks[index]
  if (!original || !chunk) return
  const change = replaceLines(original, chunk.fromA, chunk.toA, linesOf(view.state.doc, chunk.fromB, chunk.toB))
  const next = ChangeSet.of(change, original.length).apply(original)
  view.dispatch({ effects: setOriginal.of(chunks.length === 1 ? null : next) })
}

export function undoChange(view: EditorView, index: number): void {
  const { original, chunks } = view.state.field(field)
  const chunk = chunks[index]
  if (!original || !chunk) return
  view.dispatch({
    changes: replaceLines(view.state.doc, chunk.fromB, chunk.toB, linesOf(original, chunk.fromA, chunk.toA)),
    effects: setOriginal.of(chunks.length === 1 ? null : original),
    userEvent: 'revert',
  })
}
