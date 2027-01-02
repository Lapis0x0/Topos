import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { Context } from '@topos/cordis'
import { RemoteClient, RemoteFileSystem } from '@topos/core/client'
import { registrationSnapshot } from '@topos/core/testing'
import { fakeEmbeddings, type FakeEmbeddings } from '../../../packages/knowledge/src/testing/fake-embeddings.ts'
import { startHost, type RunningHost } from './index.ts'

/** YOLO and the whiteboard switched off and on at a whole host, with a client connected. */

const MCP = join(import.meta.dirname, '../../../packages/agent/src/host/testing/mcp-server.mjs')
const SWITCHES = '.topos/config/plugins.json'
const encode = (value: unknown) => new TextEncoder().encode(JSON.stringify(value))

let root: string
let host: RunningHost
let client: Context
let embeddings: FakeEmbeddings
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'topos-plugins-'))
  embeddings = await fakeEmbeddings()
  await mkdir(join(root, 'vault/.topos/config'), { recursive: true })
  for (let i = 0; i < 20; i++) await writeFile(join(root, `vault/Note ${i}.md`), `# Note ${i}\n\nSomething about ${i}.\n`)
  const config = (name: string, value: unknown) => writeFile(join(root, `vault/.topos/config/${name}.json`), JSON.stringify(value))
  await config('models', {
    providers: [{ id: 'fake', name: 'Fake', preset: 'custom', api: 'openai-compatible', baseUrl: embeddings.url }],
    embeddingModels: [{ providerId: 'fake', model: 'bag', dimension: 64 }],
  })
  await config('knowledge', {
    enabled: true,
    knowledgeBases: [{ id: 'all', name: 'All', include: [], exclude: [] }],
    embedding: { provider: 'fake', model: 'bag', dimension: 64 },
  })
  host = await startHost({ vault: join(root, 'vault'), data: join(root, 'data'), port: 0, token: 't' })
  client = new Context()
  await client.use((ctx: Context) => {
    ctx.use(RemoteClient, { url: host.url, token: 't', backoff: [20] })
    ctx.use(RemoteFileSystem)
  })
})
afterEach(async () => {
  await client.fiber.dispose()
  await host.stop()
  await embeddings.close()
  await rm(root, { recursive: true, force: true })
})

const flip = (on: boolean) => client.fs.write(SWITCHES, encode({ enabled: { yolo: on, whiteboard: on } }))
const mcpProcesses = () =>
  execFileSync('ps', ['-axo', 'ppid=,command='], { encoding: 'utf8' })
    .split('\n')
    .filter((line) => Number.parseInt(line, 10) === process.pid && line.includes(MCP)).length
/** One call to each of them, as the client makes them the moment it has switched them on. */
const ask = async () => {
  const servers = await client.remote.call('agent', 'mcpServers', [])
  await client.remote.call('knowledge', 'state', [])
  await client.remote.call('agent', 'tools', [])
  return servers
}

it('stops everything they run and keeps what they wrote, however often', { timeout: 60_000 }, async () => {
  await client.remote.call('agent', 'saveMcpServer', [
    null,
    { name: 'test', enabled: true, connection: { transport: 'stdio', command: process.execPath, args: [MCP], env: { GREETING: 'hi' } } },
  ])
  await expect.poll(mcpProcesses, { timeout: 10_000 }).toBe(1)
  await client.remote.call('knowledge', 'index', [['all'], 'sync'])
  await expect.poll(() => embeddings.inputs.length, { timeout: 10_000 }).toBeGreaterThan(0)

  await flip(false)
  await host.root.hostPlugins.settled()
  expect(mcpProcesses()).toBe(0)
  const asked = embeddings.inputs.length
  await expect(ask()).rejects.toThrow(/not exposed/)
  const off = registrationSnapshot(host.root)
  expect(off['service:rpc']).not.toContain('agent')
  // boards stay in the index: they follow the notes they show
  expect(JSON.stringify(off['service:metadata'])).toContain('whiteboard')

  for (let i = 0; i < 10; i++) {
    await flip(true)
    // every other time it is switched off before all of it has started
    if (i % 2) await ask()
    await flip(false)
  }
  await host.root.hostPlugins.settled()
  expect(registrationSnapshot(host.root)).toEqual(off)
  expect(mcpProcesses()).toBe(0)
  expect(embeddings.inputs.length - asked).toBeLessThan(60)
  const quiet = embeddings.inputs.length
  await client.fs.write('Note 1.md', new TextEncoder().encode('# Note 1\n\nChanged.\n'))
  await new Promise((done) => setTimeout(done, 500))
  expect(embeddings.inputs.length).toBe(quiet)

  await flip(true)
  expect(JSON.stringify(await ask())).toContain('"test"')
  await expect.poll(mcpProcesses, { timeout: 10_000 }).toBe(1)
})
