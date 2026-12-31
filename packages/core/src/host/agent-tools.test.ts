import { describe, expect, it } from 'vitest'
import { Context } from '@topos/cordis'
import { emptyMetadata } from '../shared/index.ts'
import { MemoryFileSystem, loadAndUnload } from '../testing/index.ts'
import { AgentTools, metadataAgentTools } from './agent-tools.ts'
import { MetadataIndex } from './metadata.ts'

async function host() {
  const root = new Context()
  await root.use((ctx: Context) => {
    ctx.use(MemoryFileSystem, { 'a.md': 'Spacing helps\n\nsee [[b]]', 'deep/b.md': 'Practice\nspacing again' })
    ctx.use(MetadataIndex, { cache: false })
    ctx.use(AgentTools)
  })
  root.metadata.registerExtractor({
    id: 'test',
    extensions: ['md'],
    extract: (bytes) => {
      const text = new TextDecoder().decode(bytes)
      const links = [...text.matchAll(/\[\[(.+?)\]\]/g)].map(({ 1: link = '', index }) => ({
        kind: 'wikilink' as const,
        link,
        from: index + 2,
        to: index + 2 + link.length,
      }))
      return { ...emptyMetadata(text), links }
    },
    rewrite: (bytes) => bytes,
  })
  await new Promise((done) => setTimeout(done, 20))
  return root
}

describe('what an agent asks of the index', () => {
  it('finds notes by their words, and the notes that link to one', async () => {
    const root = await host()
    await root.use(metadataAgentTools)
    const run = async (name: string, input: Record<string, unknown>) =>
      root.agentTools
        .list()
        .find((tool) => tool.name === name)!
        .run(input)
    const { text } = await run('search_notes', { query: 'spacing' })
    expect(text).toContain('a.md\n  1: Spacing helps')
    expect(text).toContain('deep/b.md\n  2: spacing again')
    expect((await run('search_notes', { query: 'nowhere' })).text).toContain('Nothing')
    expect((await run('backlinks', { path: 'deep/b.md' })).text).toBe('a.md\n  3: see [[b]]')
    expect(await run('backlinks', { path: 'gone.md' })).toMatchObject({ isError: true })
    expect(await run('search_notes', {})).toMatchObject({ isError: true })
  })

  it('goes with the plugin that offers it, and takes no name twice', async () => {
    const root = await host()
    const { before, after } = await loadAndUnload(root, metadataAgentTools)
    expect(after).toEqual(before)
    expect(root.agentTools.list()).toEqual([])
    const tool = {
      name: 'x',
      title: { en: 'X', zh: 'X' },
      description: '',
      input: {},
      kind: 'read' as const,
      run: async () => ({ text: '' }),
    }
    root.agentTools.register(tool)
    expect(() => root.agentTools.register(tool)).toThrow()
  })
})
