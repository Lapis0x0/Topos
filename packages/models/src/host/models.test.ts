import { mkdtemp, readdir, readFile, rm, stat, writeFile, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Context } from '@topos/cordis'
import { MemoryFileSystem } from '@topos/core/testing'
import { Net } from '@topos/core/host'
import { startFakeModelServer, type FakeModelServer } from '../testing/index.ts'
import type { ApiType, ChatModel, ModelProvider, TextRequest } from '../shared/index.ts'
import { listModels } from './http.ts'
import { HostModels } from './models.ts'

let server: FakeModelServer
let root: Context
let models: HostModels
let dir: string

const provider = (patch: Partial<ModelProvider> = {}): ModelProvider => ({
  id: 'relay-1',
  name: 'Relay',
  preset: 'custom',
  api: 'openai-compatible',
  baseUrl: `${server.url}/v1`,
  ...patch,
})
const model = (name: string, patch: Partial<ChatModel> = {}): ChatModel => ({ providerId: 'relay-1', model: name, ...patch })

async function configure(config: Record<string, unknown>, key = server.key) {
  await root.fs.write('.topos/config/models.json', new TextEncoder().encode(JSON.stringify(config)))
  for (const { id, baseUrl } of (config.providers ?? []) as ModelProvider[]) await models.secrets.change(id, { baseUrl, key, headers: [] })
}

const ask = (name: string, more: Partial<TextRequest> = {}): TextRequest => ({
  model: { provider: 'relay-1', model: name },
  messages: [{ role: 'user', content: 'hi' }],
  ...more,
})

async function all(request: TextRequest) {
  const pieces: string[] = []
  for await (const text of models.stream(request)) pieces.push(text)
  return pieces
}

beforeEach(async () => {
  server = await startFakeModelServer()
  dir = await mkdtemp(join(tmpdir(), 'topos-models-'))
  await mkdir(join(dir, 'vault'))
  root = new Context()
  await root.use((ctx: Context) => {
    ctx.use(MemoryFileSystem, {})
    ctx.use(Net, { systemProxy: async () => `PROXY ${new URL(server.url).host}` })
    ctx.use(HostModels, { vault: join(dir, 'vault'), data: join(dir, 'data') })
  })
  await vi.waitFor(() => expect(root.get('models', false)).toBeDefined())
  models = root.models as HostModels
})
afterEach(async () => {
  await server.stop()
  await rm(dir, { recursive: true, force: true })
})

describe('asking a model', () => {
  it.each<[ApiType, string]>([
    ['openai-compatible', '/v1'],
    ['openai-responses', '/v1'],
    ['anthropic', ''],
    ['gemini', ''],
  ])('speaks %s', async (api, path) => {
    await configure({ providers: [provider({ api, baseUrl: server.url + path })], chatModels: [model('fake-answer')] })
    const messages: TextRequest['messages'] = [
      { role: 'user', content: 'one' },
      { role: 'assistant', content: 'two' },
      { role: 'user', content: 'three' },
    ]
    expect(await all(ask('fake-answer', { system: 'Be brief.', messages }))).toEqual(['Hello', ' there'])
    for (const said of ['Be brief.', 'one', 'two', 'three']) expect(JSON.stringify(server.requests[0]!.body)).toContain(said)
    expect(server.requests[0]!.cut).toBe(false)
  })

  it.each<[ApiType, string]>([
    ['openai-compatible', '/v1'],
    ['openai-responses', '/v1'],
    ['anthropic', ''],
    ['gemini', ''],
  ])('reaches %s by the proxy of the system', async (api, path) => {
    // nobody is called that: only the proxy, which the fake server plays too, can answer
    const away = provider({ api, baseUrl: `http://models.invalid${path}` })
    await configure({ providers: [away], chatModels: [model('fake-answer')] })
    expect(await all(ask('fake-answer'))).toEqual(['Hello', ' there'])
    if (api !== 'openai-compatible') return
    expect(await listModels(root.net.fetch, away, { key: server.key, headers: {} }, 'chat', AbortSignal.timeout(5000))).toContain(
      'fake-answer',
    )
    expect(await models.dimension({ provider: 'relay-1', model: 'fake-embedding' })).toBe(3)
  })

  it('closes the connection when the signal is aborted, and throws its reason', async () => {
    await configure({ providers: [provider()], chatModels: [model('fake-endless')] })
    const stop = new AbortController()
    const read = async () => {
      for await (const _ of models.stream(ask('fake-endless', { signal: stop.signal }))) stop.abort(new Error('moved on'))
    }
    await expect(read()).rejects.toThrow('moved on')
    await vi.waitFor(() => expect(server.requests[0]!.cut).toBe(true))
  })

  it('closes the connection when the reader leaves, and when the plugin is unloaded', async () => {
    await configure({ providers: [provider()], chatModels: [model('fake-endless')] })
    for await (const _ of models.stream(ask('fake-endless'))) break
    await vi.waitFor(() => expect(server.requests[0]!.cut).toBe(true))

    const reading = all(ask('fake-endless'))
    const failed = expect(reading).rejects.toThrow('stopping')
    await vi.waitFor(() => expect(server.requests).toHaveLength(2))
    await root.fiber.dispose()
    await failed
    await vi.waitFor(() => expect(server.requests[1]!.cut).toBe(true))
  })

  it('gives up on a model that does not begin, and closes the connection', async () => {
    await configure({ providers: [provider()], chatModels: [model('fake-silent')], timeoutSeconds: 0.1 })
    await expect(all(ask('fake-silent'))).rejects.toMatchObject({ code: 'timeout' })
    await vi.waitFor(() => expect(server.requests[0]!.cut).toBe(true))
  })

  it('lets an answer that has begun take its time', async () => {
    await configure({ providers: [provider()], chatModels: [model('fake-endless')], timeoutSeconds: 0.1 })
    let pieces = 0
    for await (const _ of models.stream(ask('fake-endless'))) if (++pieces === 12) break
    expect(pieces).toBe(12)
  })

  it('says what the provider said, without the key it repeats', async () => {
    await configure({ providers: [provider()], chatModels: [model('fake-broken')] })
    const error = await all(ask('fake-broken')).catch((reason: Error) => reason)
    expect(error).toMatchObject({ code: 'upstream', status: 400 })
    expect((error as Error).message).toContain('bad request signed with •••')
    expect((error as Error).message).not.toContain(server.key)
  })

  it('takes the model of the slot, else of the one it follows, else the first that is on', async () => {
    const chatModels = [model('off', { enabled: false }), model('a'), model('b'), model('c')]
    const ref = (name: string) => ({ provider: 'relay-1', model: name })
    const resolved = async (defaults: object) => {
      await configure({ providers: [provider()], chatModels, defaults })
      return models.resolve('completion')?.model
    }
    expect(await resolved({ completion: ref('c'), writing: ref('b') })).toBe('c')
    expect(await resolved({ completion: ref('off'), writing: ref('b'), chat: ref('c') })).toBe('b')
    expect(await resolved({ title: ref('b'), chat: ref('c') })).toBe('c')
    expect(await resolved({})).toBe('a')
    await configure({})
    await vi.waitFor(() => expect(models.resolve('chat')).toBeNull())
    await expect(all({ model: 'chat', messages: [] })).rejects.toMatchObject({ code: 'no-model' })
  })

  it('does not take a key from the environment', async () => {
    vi.stubEnv('OPENAI_API_KEY', 'sk-from-the-shell')
    try {
      await configure({ providers: [provider()], chatModels: [model('fake-answer')] }, '')
      await expect(all(ask('fake-answer'))).rejects.toMatchObject({ status: 401 })
      expect(server.requests[0]!.headers.authorization).toBeUndefined()
      await configure({ providers: [provider({ preset: 'openai' })], chatModels: [model('fake-answer')] }, '')
      await expect(all(ask('fake-answer'))).rejects.toMatchObject({ code: 'no-key' })
      expect(server.requests).toHaveLength(1)
    } finally {
      vi.unstubAllEnvs()
    }
  })
})

describe('what is sent', () => {
  const sent = async (chatModel: ChatModel, request: Partial<TextRequest> = {}, from = provider()) => {
    await configure({ providers: [from], chatModels: [chatModel] })
    await all(ask(chatModel.model, request))
    return server.requests.at(-1)!.body
  }

  it('asks a plain model for nothing it may not know', async () => {
    const body = await sent(model('fake-answer'))
    expect(body).toEqual({
      model: 'fake-answer',
      messages: [{ role: 'user', content: 'hi' }],
      stream: true,
      stream_options: { include_usage: true },
    })
  })

  it('turns thinking off in the words the model knows, unless asked to think', async () => {
    expect(await sent(model('deepseek-v4-flash'))).toMatchObject({ thinking: { type: 'disabled' } })
    expect(await sent(model('deepseek-v4-flash'), { reasoning: 'high' })).toMatchObject({
      thinking: { type: 'enabled' },
      reasoning_effort: 'high',
    })
    expect(await sent(model('qwen3-max'))).toMatchObject({ enable_thinking: false })
    expect(await sent(model('gpt-5.4-mini'))).toMatchObject({ reasoning_effort: 'none' })
    expect(await sent(model('mystery', { thinking: 'deepseek' }))).toMatchObject({ thinking: { type: 'disabled' } })
    expect(await sent(model('deepseek-v4-flash'), { reasoning: 'auto' })).not.toHaveProperty('thinking')
    const plain = await sent(model('deepseek-v4-flash', { thinking: 'none' }), { reasoning: 'high' })
    expect(plain).not.toHaveProperty('thinking')
    expect(plain).not.toHaveProperty('reasoning_effort')
  })

  it('asks a model that cannot stop thinking to think least', async () => {
    expect(await sent(model('gpt-6-astra'))).toMatchObject({ reasoning_effort: 'low' })
  })

  it('sends the parameters of the model, a request’s own first, and none that would do more than answer', async () => {
    const parameters: ChatModel['parameters'] = [
      { key: 'top_k', value: '40', type: 'number' },
      { key: 'enable_search', value: 'true', type: 'boolean' },
      { key: 'seed', value: 'not a number', type: 'number' },
    ]
    const body = await sent(model('fake-answer', { temperature: 0.3, topP: 0.9, maxTokens: 500, parameters }), {
      temperature: 0,
      maxTokens: 20,
    })
    expect(body).toMatchObject({ temperature: 0, top_p: 0.9, max_tokens: 20, top_k: 40 })
    expect(body).not.toHaveProperty('enable_search')
    expect(body).not.toHaveProperty('seed')
  })

  it('leaves the length to Gemini and gives Anthropic the limit it insists on', async () => {
    const gemini = await sent(model('fake-answer', { topP: 0.5 }), {}, provider({ api: 'gemini', baseUrl: server.url }))
    expect(gemini.generationConfig).toMatchObject({ topP: 0.5 })
    expect(gemini.generationConfig).not.toHaveProperty('maxOutputTokens')
    const anthropic = await sent(model('fake-answer', { topP: 0.5 }), {}, provider({ api: 'anthropic', baseUrl: `${server.url}/v1` }))
    expect(anthropic).toMatchObject({ top_p: 0.5, max_tokens: 8192 })
    expect(server.requests.at(-1)!.path).toBe('/v1/messages')
  })
})

describe('for the other plugins on the host', () => {
  it('gives pi the person’s providers, which send what the settings say', async () => {
    const parameters: ChatModel['parameters'] = [{ key: 'enable_search', value: 'true', type: 'boolean' }]
    await configure({ providers: [provider()], chatModels: [model('fake-answer', { temperature: 0.3, parameters })] })
    await vi.waitFor(() => expect(models.pi.getModel('relay-1', 'fake-answer')).toBeDefined())
    const found = models.pi.getModel('relay-1', 'fake-answer')!
    const answer = await models.pi.completeSimple(found, { messages: [{ role: 'user', content: 'hi', timestamp: 0 }] })
    expect(answer).toMatchObject({ stopReason: 'stop', content: [{ type: 'text', text: 'Hello there' }] })
    expect(server.requests[0]!.body).toMatchObject({ temperature: 0.3, enable_search: true })
    expect(server.requests[0]!.body).not.toHaveProperty('max_tokens')
  })

  it('keeps the key out of what pi says went wrong', async () => {
    await configure({ providers: [provider()], chatModels: [model('fake-broken')] })
    await vi.waitFor(() => expect(models.pi.getModel('relay-1', 'fake-broken')).toBeDefined())
    const answer = await models.pi.completeSimple(models.pi.getModel('relay-1', 'fake-broken')!, { messages: [] })
    expect(answer.errorMessage).toContain('•••')
    expect(answer.errorMessage).not.toContain(server.key)
  })

  it('says where embeddings are made, and how long they are', async () => {
    await configure({ providers: [provider(), provider({ id: 'claude', api: 'anthropic' })], embeddingModels: [] })
    expect(await models.endpoint('relay-1')).toEqual({ baseUrl: `${server.url}/v1`, apiKey: server.key, headers: {} })
    expect(await models.endpoint('claude')).toBeNull()
    expect(await models.endpoint('gone')).toBeNull()
    expect(await models.dimension({ provider: 'relay-1', model: 'fake-embedding' })).toBe(3)
  })
})

describe('keys', () => {
  const keys = () => join(dir, 'data', 'model-keys')

  it('are in a file only the owner may read, outside the vault', async () => {
    await configure({ providers: [provider()], chatModels: [] })
    const [file] = await readdir(keys())
    expect(await readFile(join(keys(), file!), 'utf8')).toContain(server.key)
    if (process.platform !== 'win32') {
      expect((await stat(join(keys(), file!))).mode & 0o777).toBe(0o600)
      expect((await stat(keys())).mode & 0o777).toBe(0o700)
    }
    expect(await models.secrets.info('relay-1', provider().baseUrl)).toEqual({ key: true, headers: [] })
  })

  it('go only to the host they were given for', async () => {
    await configure({ providers: [provider()], chatModels: [model('fake-answer')] })
    const other = await startFakeModelServer()
    try {
      const moved = { providers: [provider({ baseUrl: `${other.url}/v1` })], chatModels: [model('fake-answer')] }
      await root.fs.write('.topos/config/models.json', new TextEncoder().encode(JSON.stringify(moved)))
      await expect(all(ask('fake-answer'))).rejects.toMatchObject({ status: 401 })
      expect(JSON.stringify(other.requests[0]!.headers)).not.toContain(server.key)
      // a change that does not mention the key does not carry the old one over either
      await models.secrets.change('relay-1', { baseUrl: `${other.url}/v1`, headers: [{ name: 'X-Team', value: 'notes' }] })
      expect(await models.secrets.info('relay-1', other.url)).toEqual({ key: false, headers: ['X-Team'] })
    } finally {
      await other.stop()
    }
  })

  it('stay when only something else changes, and go when emptied', async () => {
    const { baseUrl } = provider()
    await models.secrets.change('relay-1', { baseUrl, key: 'one', headers: [{ name: 'X-Team', value: 'notes' }] })
    await models.secrets.change('relay-1', { baseUrl, headers: [{ name: 'X-Team' }, { name: 'X-Gone' }] })
    expect(await models.secrets.read('relay-1', baseUrl)).toMatchObject({ key: 'one', headers: { 'X-Team': 'notes' } })
    await models.secrets.change('relay-1', { baseUrl, key: '', headers: [] })
    expect(await readdir(keys())).toEqual([])
  })

  it('keep to their folder whatever a provider is called', async () => {
    await models.secrets.change('../../escape', { baseUrl: server.url, key: 'k-123', headers: [] })
    expect(await readdir(keys())).toHaveLength(1)
    expect(await readdir(dir)).toEqual(['data', 'vault'])
  })

  it('are not written when the data folder is in the vault', async () => {
    const inside = new HostModels(new Context(), { vault: dir, data: join(dir, 'data') })
    await expect(inside.secrets.change('a', { baseUrl: server.url, key: 'k-123', headers: [] })).rejects.toThrow('inside the vault')
    await writeFile(join(dir, 'done'), '')
  })
})
