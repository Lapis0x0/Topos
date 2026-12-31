import { describe, expect, it } from 'vitest'
import { Context } from '@topos/cordis'
import { AgentTools } from '@topos/core/host'
import { MemoryFileSystem, loadAndUnload } from '@topos/core/testing'
import { boardAgentTools } from './board-tools.ts'

const BOARD = JSON.stringify({
  version: 1,
  camera: { x: 0, y: 0, scale: 1 },
  nodes: [
    { id: 'c-1', type: 'text', x: 0, y: 0, w: 260, h: 156, text: 'Spacing' },
    { id: 'c-2', type: 'file', x: 300, y: 0, w: 390, h: 390, file: 'note.md' },
  ],
  edges: [],
})

interface Saved {
  nodes: { id: string }[]
  edges: unknown[]
}

async function vault() {
  const root = new Context()
  await root.use((ctx: Context) => {
    ctx.use(MemoryFileSystem, { 'b.yoloboard': BOARD, 'note.md': '---\na: 1\n---\nWhy it works' })
    ctx.use(AgentTools)
  })
  return root
}

async function tools() {
  const root = await vault()
  await root.use(boardAgentTools)
  const run = (name: string, input: Record<string, unknown>) =>
    root.agentTools
      .list()
      .find((tool) => tool.name === name)!
      .run(input)
  const board = async (path: string) => JSON.parse(new TextDecoder().decode(await root.fs.read(path))) as Saved
  return { run, board }
}

describe('a whiteboard in the hands of an agent', () => {
  it('is read as a summary, with the notes its cards show', async () => {
    const { run } = await tools()
    const { text } = await run('read_board', { path: 'b.yoloboard' })
    expect(text).toContain('c-1')
    expect(text).toContain('Why it works')
    expect(text).not.toContain('"nodes"')
    expect((await run('read_board', { path: 'b.yoloboard', card: 'c-1' })).text).toContain('Spacing')
  })

  it('gets cards and connections, and says which', async () => {
    const { run, board } = await tools()
    const result = await run('edit_board', { path: 'b.yoloboard', create: [{ text: 'Practice' }], connect: [{ from: 'c-1', to: 'c-2' }] })
    const { nodes, edges } = await board('b.yoloboard')
    expect(nodes).toHaveLength(3)
    expect(edges).toHaveLength(1)
    expect(result.text).toContain(nodes[2]!.id)
    expect(result.edits).toMatchObject([{ path: 'b.yoloboard', before: BOARD }])
  })

  it('stays as it is when the edit makes no sense', async () => {
    const { run, board } = await tools()
    for (const edit of [{ create: [{ file: 'gone.md' }] }, { delete: ['nobody'] }, { connect: [{ from: 'c-1', to: 'c-9' }] }]) {
      expect(await run('edit_board', { path: 'b.yoloboard', ...edit })).toMatchObject({ isError: true })
    }
    expect((await board('b.yoloboard')).nodes).toHaveLength(2)
    expect(await run('edit_board', { path: 'note.md' })).toMatchObject({ isError: true })
    expect(await run('edit_board', { path: '../b.yoloboard' })).toMatchObject({ isError: true })
  })

  it('is made empty, never over another', async () => {
    const { run, board } = await tools()
    expect(await run('create_board', { path: 'new/plan.yoloboard' })).toMatchObject({
      edits: [{ path: 'new/plan.yoloboard', before: null }],
    })
    expect((await board('new/plan.yoloboard')).nodes).toEqual([])
    expect(await run('create_board', { path: 'b.yoloboard' })).toMatchObject({ isError: true })
  })

  it('leaves no tool behind when unloaded', async () => {
    const root = await vault()
    const { before, after } = await loadAndUnload(root, boardAgentTools)
    expect(after).toEqual(before)
    expect(root.agentTools.list()).toEqual([])
  })
})
