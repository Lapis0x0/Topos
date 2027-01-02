import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Context } from '@topos/cordis'
import { AgentTools, MetadataIndex, Net, NodeFileSystem, RpcServer } from '@topos/core/host'
import { loadAndUnload } from '@topos/core/testing'
import { markdownHost } from '@topos/markdown/host'
import { fakeEmbeddings, type FakeEmbeddings } from '../testing/fake-embeddings.ts'
import type { KnowledgeRemoteApi } from '../shared/remote.ts'
import { knowledgeHost } from './index.ts'

const NOTES = {
  'notes/apples.md': '# Apples\n\nApples and pears ripen in the orchard in autumn.',
  'notes/orchard.md': '# Orchard\n\nThe orchard needs pruning before the apples ripen.',
  'notes/taxes.md': '# Taxes\n\nThe quarterly tax filing is due in April.',
  'journal/today.md': 'Bought a ladder.',
}
const KB = { id: 'garden', name: 'Garden', description: 'Fruit and trees', include: ['notes'], exclude: [] }

let vault: string
let embeddings: FakeEmbeddings
const roots: Context[] = []

beforeEach(async () => {
  vault = await mkdtemp(join(tmpdir(), 'topos-knowledge-'))
  embeddings = await fakeEmbeddings()
  for (const [path, text] of Object.entries(NOTES)) await put(path, text)
  await configure({})
})

afterEach(async () => {
  for (const root of roots.splice(0)) await root.fiber.dispose()
  await embeddings.close()
  await rm(vault, { recursive: true, force: true })
})

async function put(path: string, text: string) {
  await mkdir(dirname(join(vault, path)), { recursive: true })
  await writeFile(join(vault, path), text)
}

const configure = (patch: object) =>
  put(
    '.topos/config/knowledge.json',
    JSON.stringify({ enabled: true, knowledgeBases: [KB], embedding: { provider: 'fake', model: 'bag' }, ...patch }),
  )

const models = { endpoint: async () => ({ baseUrl: embeddings.url, apiKey: 'test' }) }

const base = (ctx: Context) => {
  ctx.use(NodeFileSystem, { root: vault })
  ctx.use(Net, {})
  ctx.use(RpcServer)
  ctx.use(MetadataIndex, { cache: false })
  ctx.use(AgentTools)
  ctx.use(markdownHost)
}

async function start() {
  const root = new Context()
  roots.push(root)
  root.provide('models', models as never)
  await root.use((ctx: Context) => {
    base(ctx)
    ctx.use(knowledgeHost, { data: join(vault, '.data') })
  })
  const handlers = () => (root.get('rpc') as unknown as { handlers: Map<string, KnowledgeRemoteApi> }).handlers
  await expect.poll(() => root.get('rpc', false) && handlers().has('knowledge')).toBe(true)
  const api = handlers().get('knowledge')!
  await api.state()
  await root.metadata.settled()
  return { root, api, tools: () => root.agentTools.list().map(({ name }) => name) }
}

async function index(api: KnowledgeRemoteApi, mode: 'sync' | 'rebuild' = 'sync') {
  await api.index([KB.id], mode)
  await expect.poll(async () => (await api.state()).runs[KB.id]?.status, { timeout: 5000 }).toBe('completed')
}

describe('knowledgeHost', () => {
  it('unloads without leaving anything', async () => {
    const root = new Context()
    roots.push(root)
    await root.use(base)
    await expect.poll(() => root.get('agentTools', false) && root.get('metadata', false)).toBeTruthy()
    const { before, loaded, after } = await loadAndUnload(root, knowledgeHost as never, { data: join(vault, '.data') })
    expect(loaded).not.toEqual(before)
    expect(after).toEqual(before)
  })

  it('indexes the scope of a base and finds notes by meaning', async () => {
    const { api, root, tools } = await start()
    expect(tools()).not.toContain('search_by_meaning')

    await index(api)

    expect(embeddings.inputs).toHaveLength(3)
    expect((await api.stats())[KB.id]).toMatchObject({ files: 3, chunks: 3, pending: 0 })
    await expect.poll(tools).toContain('search_by_meaning')
    const tool = root.agentTools.list().find(({ name }) => name === 'search_by_meaning')!
    expect(tool.description).toContain('Garden - Fruit and trees')
    const answer = await tool.run({ query: 'when do apples ripen' })
    expect(answer.text).toContain('notes/apples.md')
    expect(await tool.run({ query: 'x', knowledgeBase: 'nope' })).toMatchObject({ isError: true })
  })

  it('embeds only what changed, and nothing for a renamed file', async () => {
    const { api } = await start()
    await index(api)
    embeddings.inputs.length = 0

    await put('notes/taxes.md', '# Taxes\n\nThe filing moved to May.')
    await index(api)
    expect(embeddings.inputs).toHaveLength(1)
    expect(embeddings.inputs[0]).toContain('May')

    embeddings.inputs.length = 0
    await rm(join(vault, 'notes/apples.md'))
    await put('notes/fruit.md', NOTES['notes/apples.md'])
    await expect.poll(async () => (await api.stats())[KB.id]?.pending).toBe(2)
    await index(api)
    expect(embeddings.inputs).toHaveLength(0)
    expect((await api.stats())[KB.id]).toMatchObject({ files: 3, pending: 0 })
  })

  it('keeps the index over a restart', async () => {
    const first = await start()
    await index(first.api)
    await first.root.fiber.dispose()
    embeddings.inputs.length = 0

    const second = await start()
    expect((await second.api.stats())[KB.id]).toMatchObject({ files: 3, pending: 0 })
    expect(second.tools()).toContain('search_by_meaning')
    await index(second.api)
    expect(embeddings.inputs).toHaveLength(0)
    expect(await readdir(join(vault, '.topos/cache/knowledge/garden'))).toEqual(['fake_bag'])
  })

  it('lists notes similar to one, leaving itself out', async () => {
    const { api } = await start()
    expect(await api.similar('notes/apples.md')).toEqual({ kind: 'source-not-indexed', indexableKbIds: [KB.id] })
    await index(api)
    const similar = await api.similar('notes/apples.md')
    expect(similar.kind === 'ready' && similar.notes.map((note) => note.path)).toEqual(['notes/orchard.md', 'notes/taxes.md'])
    expect(await api.indexedCount()).toBe(3)
  })

  it('records the files the model refuses, and tries the others', async () => {
    embeddings.fail = (text) => (text.includes('tax') ? 400 : undefined)
    const { api } = await start()
    await index(api)
    expect((await api.state()).runs[KB.id]?.permanentFailedPaths).toEqual(['notes/taxes.md'])
  })

  it('fails the run when the model refuses everything, and answers searches by keywords', async () => {
    const { api, root, tools } = await start()
    await index(api)
    await expect.poll(tools).toContain('search_by_meaning')
    embeddings.fail = () => 401
    await put('notes/taxes.md', 'changed entirely')
    await api.index([KB.id], 'sync')
    await expect.poll(async () => (await api.state()).runs[KB.id]?.status).toBe('failed')
    const tool = root.agentTools.list().find(({ name }) => name === 'search_by_meaning')!
    const answer = await tool.run({ query: 'ladder' })
    expect(answer.text).toContain('keywords only')
    expect(answer.text).toContain('journal/today.md')
  })

  it('drops the index of a base that is deleted', async () => {
    const { api, root, tools } = await start()
    await index(api)
    await root.fs.write(
      '.topos/config/knowledge.json',
      new TextEncoder().encode(JSON.stringify({ enabled: true, knowledgeBases: [], embedding: { provider: 'fake', model: 'bag' } })),
    )
    await expect.poll(tools).not.toContain('search_by_meaning')
    await expect(readdir(join(vault, '.topos/cache/knowledge/garden'))).rejects.toThrow()
  })
})
