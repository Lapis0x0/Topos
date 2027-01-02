import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Context } from '@topos/cordis'
import { Config, RemoteClient, RemoteFileSystem } from '@topos/core/client'
import { coreHost } from '@topos/core/host'
import { modelsHost } from '../host/index.ts'
import { startFakeModelServer, type FakeModelServer } from '../testing/index.ts'
import type { TextRequest } from '../shared/index.ts'
import { RemoteModels } from './service.ts'

let server: FakeModelServer
let host: Context
let client: Context
let dir: string

beforeEach(async () => {
  server = await startFakeModelServer()
  dir = await mkdtemp(join(tmpdir(), 'topos-models-'))
  const vault = join(dir, 'vault')
  await mkdir(vault)
  host = new Context()
  await host.use((ctx: Context) => {
    ctx.use(coreHost, { vault, port: 0, host: '127.0.0.1', token: 't' })
    ctx.use(modelsHost, { vault, data: join(dir, 'data') })
  })
  await vi.waitFor(() => {
    expect(host.get('server', false)?.port).toBeGreaterThan(0)
    expect(host.get('rpc', false)?.exposed()).toContain('models')
  })
  const config = {
    providers: [{ id: 'relay', name: 'Relay', preset: 'custom', api: 'openai-compatible', baseUrl: `${server.url}/v1` }],
    chatModels: ['fake-answer', 'fake-endless', 'fake-broken'].map((model) => ({ providerId: 'relay', model })),
  }
  await host.fs.write('.topos/config/models.json', new TextEncoder().encode(JSON.stringify(config)))
  client = new Context()
  await client.use((ctx: Context) => {
    ctx.use(RemoteClient, { url: host.server.url, token: 't' })
    ctx.use(RemoteFileSystem)
    ctx.use(Config)
    ctx.use(RemoteModels)
  })
  await vi.waitFor(() => expect(client.get('models', false)).toBeDefined())
  const api = client.remote.service('models')
  await api.setSecrets('relay', { baseUrl: `${server.url}/v1`, key: server.key, headers: [{ name: 'X-Team', value: 'secret-team' }] })
})
afterEach(async () => {
  await client.fiber.dispose()
  await host.fiber.dispose()
  await server.stop()
  await rm(dir, { recursive: true, force: true })
})

const ask = (model: string, signal?: AbortSignal): TextRequest => ({
  model: { provider: 'relay', model },
  messages: [{ role: 'user', content: 'hi' }],
  signal,
})

async function all(request: TextRequest) {
  const pieces: string[] = []
  for await (const text of client.models.stream(request)) pieces.push(text)
  return pieces
}

it('passes an answer on piece by piece', async () => {
  expect(await all(ask('fake-answer'))).toEqual(['Hello', ' there'])
  expect(client.models.resolve('completion')).toEqual({ provider: 'relay', model: 'fake-answer' })
  expect(await all({ ...ask(''), model: 'completion' })).toEqual(['Hello', ' there'])
})

it('asks by settings that were changed just before', async () => {
  const defaults = { chat: { provider: 'relay', model: 'fake-broken' } }
  await client.config.update('models', { defaults })
  await expect(all({ ...ask(''), model: 'chat' })).rejects.toMatchObject({ status: 400 })
})

it('closes the connection to the provider when the signal is aborted here, when the reader leaves, and when the page goes away', async () => {
  const stop = new AbortController()
  const read = async (signal?: AbortSignal) => {
    for await (const _ of client.models.stream(ask('fake-endless', signal))) stop.abort(new Error('moved on'))
  }
  await expect(read(stop.signal)).rejects.toThrow('moved on')
  await vi.waitFor(() => expect(server.requests[0]!.cut).toBe(true))

  for await (const _ of client.models.stream(ask('fake-endless'))) break
  await vi.waitFor(() => expect(server.requests[1]!.cut).toBe(true))

  const reading = read()
  const failed = expect(reading).rejects.toThrow()
  await vi.waitFor(() => expect(server.requests).toHaveLength(3))
  await client.fiber.dispose()
  await failed
  await vi.waitFor(() => expect(server.requests[2]!.cut).toBe(true))
})

it('does not ask at all for one who left before the host got to it', async () => {
  const stop = new AbortController()
  const reading = all(ask('fake-endless', stop.signal))
  stop.abort(new Error('never mind'))
  await expect(reading).rejects.toThrow('never mind')
  await client.remote.service('models').secrets('relay')
  expect(server.requests).toEqual([])
})

it('says why a model failed', async () => {
  await expect(all(ask('fake-broken'))).rejects.toMatchObject({ code: 'upstream', status: 400 })
  await expect(all(ask('gone'))).rejects.toMatchObject({ code: 'no-model' })
})

it('tries a model out and lets go of it', async () => {
  const models = client.models as RemoteModels
  expect(await models.test({ provider: 'relay', model: 'fake-endless' })).toBeGreaterThan(0)
  await vi.waitFor(() => expect(server.requests[0]!.cut).toBe(true))
  await expect(models.test({ provider: 'relay', model: 'fake-broken' })).rejects.toMatchObject({ status: 400 })
  expect(await models.dimension({ provider: 'relay', model: 'fake-embedding' })).toBe(3)
})

it('never lets a key out of the host', async () => {
  const sent: string[] = []
  const api = client.remote.service('models')
  const say = async (answer: Promise<unknown>) => sent.push(JSON.stringify(await answer.catch((error: Error) => error.message)))
  await say(api.secrets('relay'))
  await say(api.available('relay', 'chat'))
  await say(api.describe('relay', ['gpt-5.4']))
  await say(api.test('nobody-listens', { provider: 'relay', model: 'fake-broken' }))
  await say((client.models as RemoteModels).test({ provider: 'relay', model: 'fake-broken' }))
  await say(all(ask('fake-broken')))
  for (const method of ['endpoint', 'pi', 'provider', 'read', 'constructor']) await say(client.remote.call('models', method, ['relay']))
  expect(sent[0]).toBe('{"key":true,"headers":["X-Team"]}')
  expect(sent.join('\n')).not.toMatch(new RegExp(`${server.key}|secret-team`))
  // nor into the vault, which every client can read
  const config = await client.fs.read('.topos/config/models.json')
  expect(new TextDecoder().decode(config)).not.toContain(server.key)
  await expect(client.fs.read('../data/model-keys/relay.json')).rejects.toThrow()
})

it('lists what the provider has, and what is known of it', async () => {
  const api = client.remote.service('models')
  expect((await api.available('relay', 'chat')).models).toContain('fake-answer')
  const [known, unknown] = await api.describe('relay', ['vendor/gpt-5.4', 'mystery'])
  expect(known).toMatchObject({ reasoning: true, input: ['text', 'image'] })
  expect(known!.contextWindow).toBeGreaterThan(100_000)
  expect(unknown).toEqual({})
})
