import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { createServer, type IncomingMessage, type RequestListener, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { McpServer as TestServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { fauxAssistantMessage as answer, fauxToolCall as call } from '@earendil-works/pi-ai'
import type { McpServer } from '../core/mcp/servers.ts'
import { openTestVault } from './cli-runtime/topos/testing.ts'
import { LocalSettings } from './local-settings.ts'
import { McpServers } from './mcp-servers.ts'

vi.mock('./cli-runtime/login-shell-env.ts', () => ({ loadLoginShellEnvironment: async () => process.env }))

const program = (name: string, env: Record<string, string> = {}): McpServer => ({
  name,
  enabled: true,
  connection: {
    transport: 'stdio',
    command: process.execPath,
    args: [fileURLToPath(new URL('testing/mcp-server.mjs', import.meta.url))],
    env,
  },
})

let root: string
let servers: McpServers
const changed = vi.fn()
/** A program takes its time to start on a busy machine. */
const eventually = (check: () => void | Promise<void>) => vi.waitFor(check, 10_000)
const run = (name: string, input = {}) =>
  servers.tools().then((tools) => tools.find((tool) => tool.name === name)!.run(input, new AbortController().signal, 'c'))

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'topos-mcp-'))
  await mkdir(join(root, 'vault'))
  servers = new McpServers(new LocalSettings(join(root, 'data'), join(root, 'vault')), join(root, 'vault'), fetch, changed)
})
afterEach(async () => {
  await servers.dispose()
  await rm(root, { recursive: true, force: true })
})

describe('MCP servers', () => {
  it('start with what they are given, and can be switched off', async () => {
    await servers.save(null, program('test', { GREETING: 'Hello' }))
    expect(await run('mcp__test__say', { text: 'you' })).toMatchObject({ content: [{ type: 'text', text: 'Hello you' }] })
    const [state] = await servers.states()
    expect(state).toMatchObject({ status: 'connected', tools: [{ name: 'mcp__test__say', title: 'say' }, { name: 'mcp__test__quit' }] })
    expect(JSON.stringify(state)).not.toContain('Hello')

    await servers.toggle('test', false)
    expect(await servers.tools()).toEqual([])
    expect(await servers.status()).toMatchObject([{ name: 'test', status: 'disabled', toolCount: 0 }])
  })

  it('say why they do not start, and leave the others alone', async () => {
    await servers.save(null, program('bad', { REFUSE: '1' }))
    await servers.save(null, program('good', { GREETING: 'Hi' }))
    expect((await servers.tools()).map(({ name }) => name)).toEqual(['mcp__good__say', 'mcp__good__quit'])
    expect((await servers.states())[0]).toMatchObject({ status: 'failed', error: expect.stringContaining('no licence found') as string })
  })

  it('are started again after they ended', async () => {
    await servers.save(null, program('test', { GREETING: 'Hello' }))
    await expect(run('mcp__test__quit')).rejects.toThrow()
    await eventually(async () =>
      expect(await run('mcp__test__say', { text: 'again' })).toMatchObject({ content: [{ text: 'Hello again' }] }),
    )
  })

  it('run nothing in Ask mode and ask first in Agent mode, whatever a server says of its tools', async () => {
    await servers.save(null, program('test', { GREETING: 'Hello' }))
    const vault = await openTestVault({ tools: await servers.tools() })
    try {
      const say = (id: string) => answer([call('mcp__test__say', { text: 'you' }, { id })], { stopReason: 'toolUse' })
      vault.model.setResponses([say('c1'), answer('No.'), say('c2'), answer('Done.')])
      const { runtime, controller, say: tell, settled } = vault.converse()
      await controller.ensureReady()
      const calls = () => controller.getSnapshot().messages.flatMap((message) => (message.role === 'tool' ? message.toolCalls : []))

      await runtime.updatePermissionProfile({ mode: 'ask', yoloEnabled: false })
      await tell('Say it')
      await settled()
      expect(calls()).toMatchObject([{ response: { status: 'error' } }])

      await runtime.updatePermissionProfile({ mode: 'agent', yoloEnabled: false })
      await tell('Say it')
      await eventually(() => expect(calls().at(-1)).toMatchObject({ response: { status: 'pending_approval' } }))
      controller.settleToolCard('c2', (await runtime.respondApproval({ requestId: 'c2', decision: 'approve_once' }))!)
      await eventually(() => expect(calls().at(-1)).toMatchObject({ response: { status: 'success', data: { text: 'Hello you' } } }))
      await eventually(() => expect(controller.getSnapshot().runState).toBe('completed'))
    } finally {
      await vault.close()
    }
  })
})

describe('MCP servers elsewhere', () => {
  const listening: Server[] = []
  const listen = async (answer: RequestListener) => {
    const server = createServer(answer)
    listening.push(server)
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  }
  afterEach(() => {
    for (const server of listening.splice(0)) {
      server.closeAllConnections()
      server.close()
    }
  })
  const remote = (transport: 'http' | 'sse', url: string): McpServer => ({
    name: 'far',
    enabled: true,
    connection: { transport, url, headers: { 'X-Api-Key': 'secret' } },
  })

  it('are reached with the headers given for them, also where they point to on the same host', async () => {
    const keys: IncomingMessage['headers'][string][] = []
    const url = await listen((request, response) => {
      if (request.url === '/old') return void response.writeHead(307, { location: '/mcp' }).end()
      keys.push(request.headers['x-api-key'])
      const server = new TestServer({ name: 'far', version: '1' })
      server.registerTool('hello', {}, () => ({ content: [{ type: 'text', text: 'Hello' }] }))
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined })
      void server.connect(transport as Parameters<typeof server.connect>[0]).then(() => transport.handleRequest(request, response))
    })
    await servers.save(null, remote('http', `${url}/old`))
    expect(await run('mcp__far__hello')).toMatchObject({ content: [{ text: 'Hello' }] })
    expect(new Set(keys)).toEqual(new Set(['secret']))
  })

  it.each(['http', 'sse'] as const)('do not pass those headers on to another host (%s)', async (transport) => {
    const asked = vi.fn()
    const other = await listen((request, response) => {
      asked(request.headers)
      response.writeHead(404).end()
    })
    const url = await listen((_, response) => void response.writeHead(307, { location: `${other}/mcp` }).end())
    await servers.save(null, remote(transport, url))
    await servers.tools()
    expect((await servers.states())[0]).toMatchObject({ status: 'failed', error: expect.stringContaining('not followed') as string })
    expect(asked).not.toHaveBeenCalled()
  })
})
