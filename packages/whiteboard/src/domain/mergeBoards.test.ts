import { describe, expect, it } from 'vitest'
import { type BoardNode, type Edge, emptyBoard, parseBoard, serializeBoard } from './fileFormat.ts'
import { mergeBoards } from './mergeBoards.ts'

const card = (id: string, text = id, more: Partial<BoardNode> = {}) =>
  ({ id, type: 'text', x: 0, y: 0, w: 100, h: 50, text, extra: {}, ...more }) as BoardNode
const note = (file: string, more: Partial<BoardNode> = {}) =>
  ({ id: 'n', type: 'file', x: 0, y: 0, w: 100, h: 50, file, extra: {}, ...more }) as BoardNode
const edge = (more: Partial<Edge> = {}): Edge => ({
  id: 'e',
  fromNode: 'a',
  toNode: 'b',
  fromEnd: 'none',
  toEnd: 'arrow',
  extra: {},
  ...more,
})
const board = (nodes: BoardNode[], x = 0, edges: Edge[] = []) =>
  serializeBoard({ ...emptyBoard(), nodes, edges, camera: { x, y: 0, scale: 1 } })
const parsed = (text: string) => {
  const result = parseBoard(text)
  if (!result.ok) throw new Error('not a board')
  return result.board
}
const texts = (text: string) => parsed(text).nodes.map((node) => (node.type === 'text' ? node.text : node.type))

describe('mergeBoards', () => {
  it('puts changes on what the file holds now: added, changed and removed cards', () => {
    const base = board([card('a'), card('b'), card('c')])
    const mine = board([card('a', 'mine'), card('c'), card('d')], 9)
    const theirs = board([card('a'), card('b'), card('c', 'theirs'), card('e')])
    const merged = mergeBoards(base, mine, theirs)
    expect(texts(merged).sort()).toEqual(['d', 'e', 'mine', 'theirs'])
  })

  it('keeps mine where the file is not a board', () => {
    const mine = board([card('a')])
    expect(mergeBoards(mine, mine, '{"nodes": [')).toBe(mine)
    expect(mergeBoards(mine, mine, '')).toBe(mine)
  })

  it('keeps what each changed of one card', () => {
    const merge = (base: BoardNode, mine: BoardNode, theirs: BoardNode) =>
      parsed(mergeBoards(board([base]), board([mine]), board([theirs]))).nodes[0]
    // moved here, its note renamed there
    expect(merge(note('Target.md'), note('Target.md', { x: 50 }), note('Goal.md'))).toEqual(note('Goal.md', { x: 50 }))
    // moved here, a link in it renamed there
    expect(merge(card('a', '[[Target]]'), card('a', '[[Target]]', { x: 50 }), card('a', '[[Goal]]'))).toEqual(
      card('a', '[[Goal]]', { x: 50 }),
    )
    // coloured here, a field unknown to this version set there; a colour taken off
    expect(merge(card('a'), card('a', 'a', { color: '1' }), card('a', 'a', { extra: { later: 1 } }))).toEqual(
      card('a', 'a', { color: '1', extra: { later: 1 } }),
    )
    expect(merge(card('a', 'a', { color: '1' }), card('a'), card('a', 'a', { color: '1', x: 9 }))).toEqual(card('a', 'a', { x: 9 }))
    // the same field on both sides: mine
    expect(merge(card('a'), card('a', 'a', { x: 1 }), card('a', 'a', { x: 2 }))).toEqual(card('a', 'a', { x: 1 }))
  })

  it('keeps what is typed here and a link renamed there, unless they are in one place', () => {
    const merge = (base: string, mine: string, theirs: string) =>
      texts(mergeBoards(board([card('a', base)]), board([card('a', mine)]), board([card('a', theirs)])))[0]
    expect(merge('See [[Target]] now', 'See [[Target]] now and then', 'See [[Goal]] now')).toBe('See [[Goal]] now and then')
    expect(merge('See [[Target]] now', 'I see [[Target]] now', 'See [[Goal]] now')).toBe('I see [[Goal]] now')
    expect(merge('one', 'two', 'three')).toBe('two')
  })

  it('moves a card that was made a note elsewhere, and leaves it a note', () => {
    const made = note('New.md', { id: 'a' })
    const merged = mergeBoards(board([card('a', 'New')]), board([card('a', 'New typed', { x: 50 })]), board([made]))
    expect(parsed(merged).nodes[0]).toEqual({ ...made, x: 50 })
  })

  it('keeps what each changed of one edge', () => {
    const cards = [card('a'), card('b')]
    const merged = mergeBoards(
      board(cards, 0, [edge()]),
      board(cards, 0, [edge({ label: 'mine' })]),
      board(cards, 0, [edge({ color: '2' })]),
    )
    expect(parsed(merged).edges).toEqual([edge({ label: 'mine', color: '2' })])
  })
})
