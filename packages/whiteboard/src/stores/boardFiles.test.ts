import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { type BoardNode, emptyBoard, parseBoard, serializeBoard } from '../domain/fileFormat.ts'
import type { BoardHost, VaultEvent } from '../platform/types.ts'
import { BoardFiles, type BoardFileView } from './boardFiles.ts'

const card = (id: string, text = id): BoardNode => ({ id, type: 'text', x: 0, y: 0, w: 100, h: 50, text, extra: {} })
const board = (cards: BoardNode[], x = 0) => serializeBoard({ ...emptyBoard(), nodes: cards, camera: { x, y: 0, scale: 1 } })
const texts = (text: string) => {
  const parsed = parseBoard(text)
  if (!parsed.ok) throw new Error('not a board')
  return parsed.board.nodes.map((node) => (node.type === 'text' ? node.text : node.type))
}

function setup(initial: Record<string, string>) {
  const files = new Map(Object.entries(initial))
  const writes: string[] = []
  let tell: (event: VaultEvent) => void = () => {}
  const snapshot = (path: string) => (files.has(path) ? { path, content: files.get(path)! } : null)
  const host = {
    vault: {
      readText: async (path: string) => files.get(path)!,
      readTextSnapshot: async (path: string) => snapshot(path),
      replaceTextIfUnchanged: async (expected: { path: string; content: string }, content: string) => {
        if (files.get(expected.path) !== expected.content) return null
        files.set(expected.path, content)
        writes.push(content)
        return { path: expected.path, content }
      },
      subscribe: (_scope: string, listener: typeof tell) => {
        tell = listener
        return () => {}
      },
    },
  } as unknown as BoardHost
  const errors: unknown[] = []
  const boards = new BoardFiles(host, (_stage, error) => errors.push(error))
  const entry = (path: string) => ({ kind: 'file' as const, path, name: path, mtime: 0 })
  return {
    files,
    writes,
    boards,
    errors,
    /** Something else wrote the file. */
    outside: (path: string, content: string) => {
      files.set(path, content)
      tell({ type: 'modify', entry: entry(path) })
    },
    renamed: (from: string, to: string) => {
      files.set(to, files.get(from)!)
      files.delete(from)
      tell({ type: 'rename', entry: entry(to), oldPath: from })
    },
  }
}

const view = (): BoardFileView & { text: string } => ({
  text: '',
  setViewData(text) {
    this.text = text
  },
  getViewData() {
    return this.text
  },
})

const settle = () => vi.advanceTimersByTimeAsync(0)

describe('a board file open as a page', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())

  it('shows nothing in a page that was closed while the file was read', async () => {
    const { boards, writes, files } = setup({ 'a.yoloboard': board([card('a')]) })
    const closed = view()
    closed.setViewData = vi.fn()
    let open = true
    const opening = boards.get('a.yoloboard').open(closed, () => open)
    open = false
    await opening
    await boards.get('a.yoloboard').close(closed)
    expect(closed.setViewData).not.toHaveBeenCalled()
    expect(writes).toEqual([])
    expect(texts(files.get('a.yoloboard')!)).toEqual(['a'])
  })

  it('is written once, a moment after changes', async () => {
    const { boards, writes } = setup({ 'a.yoloboard': board([card('a')]) })
    const file = boards.get('a.yoloboard')
    const one = view()
    await file.open(one)
    one.text = board([card('a'), card('b')])
    file.requestSave()
    one.text = board([card('a'), card('b'), card('c')])
    file.requestSave()
    expect(writes).toEqual([])
    await vi.advanceTimersByTimeAsync(1000)
    expect(writes.map(texts)).toEqual([['a', 'b', 'c']])
  })

  it('is not written for having been looked at somewhere else', async () => {
    const { boards, writes } = setup({ 'a.yoloboard': board([card('a')]) })
    const file = boards.get('a.yoloboard')
    const one = view()
    await file.open(one)
    one.text = board([card('a')], 500)
    await file.close(one)
    expect(writes).toEqual([])
  })

  it('is written when a view closes with a change', async () => {
    const { boards, writes } = setup({ 'a.yoloboard': board([card('a')]) })
    const file = boards.get('a.yoloboard')
    const one = view()
    await file.open(one)
    one.text = board([card('a', 'typed')])
    await file.close(one)
    expect(writes.map(texts)).toEqual([['typed']])
  })

  it('shows what something else wrote, and keeps what is changed here with it', async () => {
    const { boards, files, outside } = setup({ 'a.yoloboard': board([card('a'), card('b')]) })
    const file = boards.get('a.yoloboard')
    const one = view()
    await file.open(one)
    outside('a.yoloboard', board([card('a', 'theirs'), card('b')]))
    await settle()
    expect(texts(one.text)).toEqual(['theirs', 'b'])

    one.text = board([card('a', 'theirs'), card('b', 'mine')])
    file.requestSave()
    outside('a.yoloboard', board([card('a', 'theirs again'), card('b'), card('c')]))
    await settle()
    expect(texts(files.get('a.yoloboard')!)).toEqual(['theirs again', 'mine', 'c'])
    expect(one.text).toBe(files.get('a.yoloboard'))
  })

  it('keeps what a card is being typed, which the view has not told of yet', async () => {
    const { boards, files, outside } = setup({ 'a.yoloboard': board([card('a')]) })
    const file = boards.get('a.yoloboard')
    const one = view()
    await file.open(one)
    one.text = board([card('a', 'typing')])
    outside('a.yoloboard', board([card('a'), card('b')]))
    await settle()
    expect(texts(files.get('a.yoloboard')!)).toEqual(['typing', 'b'])
    expect(one.text).toBe(files.get('a.yoloboard'))
  })

  it('keeps a card moved here and the new name its note was given meanwhile', async () => {
    const note = (x: number, file: string): BoardNode => ({ id: 'n', type: 'file', x, y: 0, w: 100, h: 50, file, extra: {} })
    const { boards, files, outside } = setup({ 'a.yoloboard': board([note(0, 'Target.md')]) })
    const file = boards.get('a.yoloboard')
    const one = view()
    await file.open(one)
    one.text = board([note(50, 'Target.md')])
    file.requestSave()
    outside('a.yoloboard', board([note(0, 'Goal.md')]))
    await settle()
    expect(files.get('a.yoloboard')).toBe(board([note(50, 'Goal.md')]))
    expect(one.text).toBe(files.get('a.yoloboard'))
  })

  it('follows its file to a new name', async () => {
    const { boards, files, renamed } = setup({ 'a.yoloboard': board([card('a')]) })
    const file = boards.get('a.yoloboard')
    const one = view()
    await file.open(one)
    renamed('a.yoloboard', 'b.yoloboard')
    expect(boards.get('b.yoloboard')).toBe(file)
    one.text = board([card('a', 'typed')])
    await file.close(one)
    expect(texts(files.get('b.yoloboard')!)).toEqual(['typed'])
  })

  it('says so when it could not be written', async () => {
    const { boards, errors } = setup({ 'a.yoloboard': board([card('a')]) })
    const file = boards.get('a.yoloboard')
    const one = view()
    await file.open(one)
    one.getViewData = () => {
      throw new Error('no')
    }
    file.requestSave()
    await expect(boards.flush()).rejects.toThrow('no')
    expect(errors).toEqual([])
  })
})
