// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'
import { history, undo } from '@codemirror/commands'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { mergeText } from './merge-text.ts'
import { keepChange, pendingMarks, showPending, undoChange } from './pending-marks.ts'

const views: EditorView[] = []
afterEach(() => views.splice(0).forEach((view) => view.destroy()))

function open(doc: string, original: string | null) {
  const told: (string | null)[] = []
  const view = new EditorView({
    state: EditorState.create({
      doc,
      extensions: [
        history(),
        pendingMarks({
          labels: () => ({ keep: 'Keep', undo: 'Undo', place: (index, count) => `${index}/${count}` }),
          onChange: (text) => told.push(text && text.toString()),
        }),
      ],
    }),
    parent: document.body,
  })
  views.push(view)
  showPending(view, original)
  const seen = () => ({
    removed: [...view.dom.querySelectorAll('.topos-markdown-pending-removed')].map((el) => el.textContent),
    added: [...view.dom.querySelectorAll('.topos-markdown-pending-added')].map((el) => el.textContent),
    places: [...view.dom.querySelectorAll('.topos-markdown-pending-choice span')].map((el) => el.textContent),
  })
  const type = (from: number, to: number, insert: string) => view.dispatch({ changes: { from, to, insert }, userEvent: 'input.type' })
  return { view, told, seen, type, text: () => view.state.doc.toString() }
}

const BEFORE = 'one\ntwo\nthree\nfour'
const AFTER = 'one\nTWO\nmore\nthree\nfour\nfive'

describe('pending changes in the editor', () => {
  it('are marked where they are, with a choice at each', () => {
    const { seen, told } = open(AFTER, BEFORE)
    expect(seen()).toEqual({ removed: ['two'], added: ['TWO', 'more', 'five'], places: ['1/2', '2/2'] })
    // being told of them is not a decision
    expect(told).toEqual([])
  })

  it('are kept or taken back one by one, and that can be undone', () => {
    const { view, told, text, seen } = open(AFTER, BEFORE)
    keepChange(view, 0)
    expect(told).toEqual(['one\nTWO\nmore\nthree\nfour'])
    expect(text()).toBe(AFTER)
    undoChange(view, 0)
    expect(text()).toBe('one\nTWO\nmore\nthree\nfour')
    expect(told.at(-1)).toBeNull()
    expect(seen().places).toEqual([])
    undo(view)
    expect(text()).toBe(AFTER)
    expect(seen().added).toEqual(['five'])
    undo(view)
    expect(seen().places).toHaveLength(2)
  })

  it.each([
    ['a line taken out', 'one\ntwo\nthree', 'one\nthree'],
    ['the last line taken out', 'one\ntwo', 'one'],
    ['a first line put in', 'one', 'zero\none'],
    ['all of it', '', 'one\ntwo'],
  ])('goes back to what it was: %s', (_name, before, after) => {
    const taken = open(after, before)
    undoChange(taken.view, 0)
    expect(taken.text()).toBe(before)
    const kept = open(after, before)
    keepChange(kept.view, 0)
    expect(kept.text()).toBe(after)
    expect(kept.told).toEqual([null])
  })

  it('leave out what the person writes elsewhere', () => {
    const { type, told, seen, text, view } = open(AFTER, BEFORE)
    type(text().indexOf('three'), text().indexOf('three'), 'my ')
    expect(seen().added).toEqual(['TWO', 'more', 'five'])
    expect(told).toEqual(['one\ntwo\nmy three\nfour'])
    // writing in a change is part of that change
    type(text().indexOf('more'), text().indexOf('more') + 4, 'less')
    expect(seen().added).toEqual(['TWO', 'less', 'five'])
    undoChange(view, 0)
    undoChange(view, 0)
    expect(text()).toBe('one\ntwo\nmy three\nfour')
  })

  it('are known before the file is read again', () => {
    const { view, seen, told } = open(BEFORE, BEFORE)
    expect(seen().places).toEqual([])
    view.dispatch({ changes: { from: 0, to: BEFORE.length, insert: AFTER } })
    expect(seen().places).toHaveLength(2)
    expect(told).toEqual([])
  })
})

describe('a text changed in two places at once', () => {
  it('has both changes', () => {
    expect(mergeText('one\ntwo\nthree\n', 'one!\ntwo\nthree\n', 'one\ntwo\nthree\nfour\n')).toBe('one!\ntwo\nthree\nfour\n')
    expect(mergeText('a', 'a', 'b')).toBe('b')
    expect(mergeText('a', 'b', 'a')).toBe('b')
  })
})
