import { expect, it } from 'vitest'
import { Context } from '@topos/cordis'
import { MemoryFileSystem, loadAndUnload } from '../testing/index.ts'
import { AgentEdits } from './agent-edits.ts'

const settle = () => new Promise((done) => setTimeout(done, 5))

async function vault(files: Record<string, string>) {
  const root = new Context()
  await root.use(MemoryFileSystem, files)
  return root
}

it('keeps the text from before the first change until all is kept, taken back or put right', async () => {
  const root = await vault({ 'a.md': 'two' })
  await root.use(AgentEdits)
  await root.agentEdits.record('a.md', 'one', 'two')
  await root.agentEdits.record('a.md', 'two', 'three')
  expect(root.agentEdits.all()).toEqual({ 'a.md': 'one' })
  await root.agentEdits.record('a.md', 'three', 'one')
  expect(root.agentEdits.all()).toEqual({})
  await root.agentEdits.record('a.md', 'one', 'two')
  await root.agentEdits.set('a.md', null)
  expect(root.agentEdits.all()).toEqual({})
})

it('follows its files, and is there again after a restart', async () => {
  const root = await vault({ 'x/a.md': '', 'x/b.md': '', 'c.md': '' })
  const scope = root.use(AgentEdits)
  await scope
  for (const path of ['x/a.md', 'x/b.md', 'c.md']) await root.agentEdits.record(path, 'old', 'new')
  await root.fs.rename('x', 'y')
  await root.fs.remove('c.md')
  await settle()
  expect(root.agentEdits.all()).toEqual({ 'y/a.md': 'old', 'y/b.md': 'old' })
  await scope.dispose()
  await root.use(AgentEdits)
  await settle()
  expect(root.agentEdits.all()).toEqual({ 'y/a.md': 'old', 'y/b.md': 'old' })
})

it('leaves nothing behind when unloaded', async () => {
  const { before, after } = await loadAndUnload(await vault({}), (ctx) => void ctx.use(AgentEdits))
  expect(after).toEqual(before)
})
