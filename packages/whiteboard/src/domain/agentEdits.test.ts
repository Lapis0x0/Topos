import { describe, expect, it } from 'vitest'
import { boardEdits, withPersonsEdit } from './agentEdits.ts'
import { type Board, parseBoard } from './fileFormat.ts'
import { boardChanges } from './mergeBoards.ts'

const board = (nodes: Record<string, string>, edges: string[][] = []): Board => {
  const result = parseBoard(
    JSON.stringify({
      version: 1,
      camera: { x: 0, y: 0, scale: 1 },
      nodes: Object.entries(nodes).map(([id, text], i) => ({ id, type: 'text', x: i * 300, y: 0, w: 260, h: 156, text })),
      edges: edges.map(([from, to]) => ({ id: `${from}-${to}`, fromNode: from, toNode: to })),
    }),
  )
  if (!result.ok) throw new Error('not a board')
  return result.board
}

describe('what an agent changed on a board', () => {
  const before = board({ a: 'one', b: 'two', c: 'three' }, [['a', 'b']])
  const after = board({ a: 'one', b: 'TWO', c: 'three', d: 'four' }, [['a', 'b'], ['b', 'd']]) // prettier-ignore

  it('is told card by card and edge by edge', () => {
    const edits = boardEdits(before, after)!
    expect(edits.marks).toEqual({ nodes: new Set(['b', 'd']), edges: new Set(['b-d']) })
    expect(edits.counts).toMatchObject({ added: 1, changed: 1, removed: 0, edgesAdded: 1 })
    expect(boardEdits(after, board({ a: 'one', b: 'TWO', c: 'three' }, [['a', 'b']]))!.counts).toMatchObject({
      removed: 1,
      edgesRemoved: 1,
    })
    expect(boardEdits(before, before)).toBeNull()
  })

  it('does not have what the person does meanwhile', () => {
    const { marks } = boardEdits(before, after)!
    const then = board({ a: 'mine', b: 'TWO!', c: 'three', d: 'four', e: 'new' }, [['a', 'b'], ['b', 'd']]) // prettier-ignore
    const original = withPersonsEdit(before, boardChanges(after, then)!, marks)
    expect(boardEdits(original, then)!.marks.nodes).toEqual(new Set(['b', 'd']))
    expect(original.nodes.map((node) => node.type === 'text' && node.text)).toEqual(['mine', 'two', 'three', 'new'])
  })
})
