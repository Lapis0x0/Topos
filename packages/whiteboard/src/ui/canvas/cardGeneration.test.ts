// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Board, BoardNode } from '../../domain/fileFormat.ts'
import type { BoardHost, WriterHost } from '../../platform/types.ts'
import { CardGeneration } from './cardGeneration.ts'

const settle = () => new Promise((done) => setTimeout(done, 0))

const card = (id: string, text: string, x = 0): BoardNode => ({ id, type: 'text', text, x, y: 0, w: 200, h: 100, extra: {} })

function setup(nodes: BoardNode[] = [card('a', 'Ants'), card('b', '', 300)], edges = [{ id: 'e', fromNode: 'a', toNode: 'b' }]) {
  let board = { version: 1, camera: { x: 0, y: 0, scale: 1 }, nodes, edges } as unknown as Board
  const bodies = new Map(nodes.map(({ id }) => [id, document.createElement('div')]))
  const asked: { prompt: string; signal: AbortSignal; say(text: string): void; end(error?: Error): void }[] = []
  const writer: WriterHost = {
    isAvailable: () => true,
    isReady: () => true,
    async *write({ prompt, signal }) {
      const queue: (string | Error | null)[] = []
      let wake = () => {}
      const put = (item: string | Error | null) => {
        queue.push(item)
        wake()
      }
      asked.push({ prompt, signal, say: put, end: (error) => put(error ?? null) })
      for (;;) {
        if (queue.length === 0) await new Promise<void>((done) => (wake = done))
        const item = queue.shift()!
        if (item === null) return
        if (item instanceof Error) throw item
        yield item
      }
    },
  }
  const notice = vi.fn()
  const host = { writer, ui: { notice }, t: (key: string) => (key === 'cardAi.failed' ? 'failed: {reason}' : key), vault: {}, pdf: {} }
  let editing: string | null = null
  const ended = vi.fn()
  const generation: CardGeneration = new CardGeneration(host as unknown as BoardHost, {
    getBoard: () => board,
    getNode: (id) => board.nodes.find((node) => node.id === id),
    getSourcePath: () => 'B.yoloboard',
    getBody: (id) => bodies.get(id) ?? null,
    isAvailable: () => true,
    isFocused: (id) => id === 'b',
    editingText: () => editing,
    beginGeneration: () => true,
    endGeneration: ended,
    reportError: () => {},
  })
  const press = (label: string) =>
    [...bodies.get('b')!.querySelectorAll('button')].find(({ textContent }) => textContent === `cardAi.${label}`)!.click()
  return {
    generation,
    writer,
    asked,
    notice,
    ended,
    press,
    bodies,
    chips: () => [...bodies.get('b')!.querySelectorAll('.topos-whiteboard-card-chip')].map(({ textContent }) => textContent),
    type: (text: string | null) => (editing = text),
    write: (text: string) => (board = { ...board, nodes: board.nodes.map((node) => (node.id === 'b' ? card('b', text) : node)) }),
    remove: () => (board = { ...board, nodes: board.nodes.filter(({ id }) => id !== 'b') }),
  }
}

describe('the instructions of an empty card', () => {
  it('are four when a card points at it, two when none does, and none without models', () => {
    const wired = setup()
    wired.generation.syncCard('b')
    expect(wired.chips()).toHaveLength(4)
    const alone = setup(undefined, [])
    alone.generation.syncCard('b')
    expect(alone.chips()).toEqual(['cardAi.instruction.ideas', 'cardAi.instruction.summarize'])
    const without = setup()
    without.writer.isAvailable = () => false
    without.generation.syncCard('b')
    expect(without.chips()).toEqual([])
  })

  it('go at the first character typed and are back when it is taken away', () => {
    const { generation, type, chips } = setup()
    type('')
    generation.syncCard('b')
    expect(chips()).toHaveLength(4)
    type('x')
    generation.syncCard('b')
    expect(chips()).toEqual([])
    type('')
    generation.syncCard('b')
    expect(chips()).toHaveLength(4)
  })
})

describe('a card being written', () => {
  let run: ReturnType<typeof setup>
  beforeEach(async () => {
    run = setup()
    run.generation.syncCard('b')
    run.press('instruction.expand')
    await settle()
    run.asked[0]!.say('One ')
    run.asked[0]!.say('two ')
    await settle()
  })

  it('shows the text as it comes and hands it over once, trimmed', async () => {
    expect(run.bodies.get('b')!.textContent).toContain('One two')
    expect(run.ended).not.toHaveBeenCalled()
    run.asked[0]!.end()
    await settle()
    expect(run.ended.mock.calls).toEqual([['b', 'One two', { edit: false }]])
  })

  it('goes on in a card that is built again', async () => {
    run.bodies.set('b', document.createElement('div'))
    run.generation.syncCard('b')
    run.asked[0]!.say('three')
    await settle()
    expect(run.bodies.get('b')!.textContent).toContain('One two three')
  })

  it('keeps what had come when stopped, and hears nothing after', async () => {
    run.press('stop')
    expect(run.asked[0]!.signal.aborted).toBe(true)
    run.asked[0]!.say('late')
    await settle()
    expect(run.ended.mock.calls).toEqual([['b', 'One two', { edit: false }]])
  })

  it('gives way to text that got into the card meanwhile', () => {
    run.generation.yieldCards()
    expect(run.generation.isGenerating('b')).toBe(true)
    run.write('By hand')
    run.generation.yieldCards()
    expect(run.ended.mock.calls).toEqual([['b', '', { edit: false }]])
    expect(run.asked[0]!.signal.aborted).toBe(true)
  })

  it('does not write over such text when it ends before hearing of it', async () => {
    run.write('By hand')
    run.asked[0]!.end()
    await settle()
    expect(run.ended.mock.calls).toEqual([['b', '', { edit: false }]])
  })

  it('ends with its card', () => {
    run.remove()
    run.generation.yieldCards()
    expect(run.asked[0]!.signal.aborted).toBe(true)
    expect(run.generation.isGenerating('b')).toBe(false)
  })

  it('says why it failed, and keeps what had come', async () => {
    run.asked[0]!.end(new Error('busy'))
    await settle()
    expect(run.notice).toHaveBeenCalledWith('failed: busy')
    expect(run.ended.mock.calls).toEqual([['b', 'One two', { edit: false }]])
  })
})
