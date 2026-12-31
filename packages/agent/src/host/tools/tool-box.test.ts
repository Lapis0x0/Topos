import { afterEach, describe, expect, it } from 'vitest'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { Context } from '@topos/cordis'
import { AgentTools } from '@topos/core/host'
import { findOwnTool } from '../../core/cli-runtime/own-tools.ts'
import { ToolBox } from './tool-box.ts'

const boxes: ToolBox[] = []

async function box() {
  const root = new Context()
  await root.use(AgentTools)
  const edits: unknown[] = []
  root.agentTools.register({
    name: 'echo',
    title: { en: 'Echo', zh: '回声' },
    description: 'Says it back.',
    input: { type: 'object', properties: { path: { type: 'string' } } },
    kind: 'edit',
    run: async ({ path }) => {
      if (path === 'bad') throw new Error('no good')
      return { text: `heard ${String(path)}`, edits: [{ path: String(path), before: null, after: 'x' }] }
    },
  })
  const made = new ToolBox(root, '/vault', async (edit) => void edits.push(edit))
  boxes.push(made)
  return { tools: made, edits }
}

afterEach(async () => {
  await Promise.all(boxes.splice(0).map((made) => made.dispose()))
})

describe('the tools as the CLIs take them', () => {
  it('take paths as the CLIs write them, and tell what they changed', async () => {
    const { tools, edits } = await box()
    expect(await tools.call('echo', { path: '/vault/a/b.md' })).toMatchObject({ text: 'heard a/b.md' })
    expect(edits).toEqual([{ path: 'a/b.md', beforeContent: null, afterContent: 'x' }])
  })

  it('answer with what went wrong instead of failing the run', async () => {
    const { tools } = await box()
    expect(await tools.call('echo', { path: 'bad' })).toEqual({ text: 'no good', isError: true })
    expect(await tools.call('gone', {})).toMatchObject({ isError: true })
  })

  it('are an MCP server that only those with the key can use', async () => {
    const { tools, edits } = await box()
    const { url, headers } = await tools.serve()
    const connect = async () => {
      const client = new Client({ name: 'test', version: '1' })
      await client.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers } }))
      return client
    }
    const client = await connect()
    expect((await client.listTools()).tools.map(({ name }) => name)).toEqual(['echo'])
    expect(await client.callTool({ name: 'echo', arguments: { path: 'x.md' } })).toMatchObject({
      content: [{ type: 'text', text: 'heard x.md' }],
    })
    expect(edits).toHaveLength(1)
    expect((await fetch(url, { method: 'POST', body: '{}' })).status).toBe(401)
  })
})

describe('finding an own tool by the name a CLI gives it', () => {
  const tools = { list: () => [{ name: 'read_board' }, { name: 'backlinks' }] }
  it.each(['mcp__topos__read_board', 'topos_read_board', 'topos: read_board', 'topos/read_board', 'read_board'])('knows %s', (name) => {
    expect(findOwnTool(tools, name)).toEqual({ name: 'read_board' })
  })
  it.each(['mcp__other__read_board', 'read_board_file', 'Bash', 'cat topos.txt backlinks.md'])('leaves %s alone', (name) => {
    expect(findOwnTool(tools, name)).toBeUndefined()
  })
})
