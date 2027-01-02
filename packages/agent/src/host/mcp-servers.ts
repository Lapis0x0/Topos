import type { Client } from '@modelcontextprotocol/sdk/client/index.js'
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { mcpToolName } from '../core/assistants/tools.ts'
import type { CliRuntimeMcpServerStatus } from '../core/cli-runtime/types.ts'
import type { McpConnection, McpServer, McpServerState } from '../core/mcp/servers.ts'
import { loadLoginShellEnvironment } from './cli-runtime/login-shell-env.ts'
import type { ToposTool } from './cli-runtime/topos/tool.ts'
import { type LocalSettings, maskServer } from './local-settings.ts'

const CONNECT_TIMEOUT = 60_000
/** How long a message waits for servers that are still starting. */
const TURN_WAIT = 15_000
const CALL_TIMEOUT = 10 * 60_000

interface Link {
  server: McpServer
  status: 'connecting' | 'connected' | 'failed' | 'idle'
  error?: string
  client?: Client
  tools: ToposTool[]
  shown: McpServerState['tools']
  ready: Promise<void>
}

/** The MCP servers of the agent that comes with Topos. They start when the agent or the settings first need them, and all conversations share them. */
export class McpServers {
  private readonly links = new Map<string, Link>()
  private disposed = false

  constructor(
    private readonly settings: LocalSettings,
    private readonly vault: string,
    private readonly fetch: typeof globalThis.fetch,
    private readonly changed: () => void,
  ) {}

  /** Every server as it is now. Starts those that are on and not running. */
  async states(): Promise<McpServerState[]> {
    const servers = await this.sync()
    return servers.map((server) => {
      const link = this.links.get(server.name)
      const { status, error, shown } = link ?? { status: 'disabled' as const, error: undefined, shown: [] }
      return { server: maskServer(server), status, ...(error ? { error } : {}), tools: shown }
    })
  }

  async tools(): Promise<ToposTool[]> {
    await this.sync()
    const links = [...this.links.values()]
    let timer: NodeJS.Timeout | undefined
    await Promise.race([Promise.all(links.map(({ ready }) => ready)), new Promise((done) => (timer = setTimeout(done, TURN_WAIT)))])
    clearTimeout(timer)
    return links.flatMap(({ tools }) => tools)
  }

  async status(): Promise<CliRuntimeMcpServerStatus[]> {
    const names = { connecting: 'pending', connected: 'connected', failed: 'failed', idle: 'pending', disabled: 'disabled' } as const
    return (await this.states()).map(({ server, status, error, tools }) => ({
      name: server.name,
      status: names[status],
      toolCount: tools.length,
      ...(error ? { errorMessage: error } : {}),
      readOnly: false,
    }))
  }

  async save(previous: string | null, server: McpServer): Promise<void> {
    await this.settings.saveMcpServer(previous, server)
    if (previous) this.drop(previous)
    await this.sync()
    this.changed()
  }

  async remove(name: string): Promise<void> {
    await this.settings.removeMcpServer(name)
    await this.sync()
    this.changed()
  }

  async toggle(name: string, enabled: boolean): Promise<void> {
    await this.settings.enableMcpServer(name, enabled)
    await this.sync()
    this.changed()
  }

  async reconnect(name: string): Promise<void> {
    this.drop(name)
    await this.sync()
    await this.links.get(name)?.ready
  }

  async dispose(): Promise<void> {
    this.disposed = true
    const links = [...this.links.values()]
    this.links.clear()
    await Promise.all(links.map(({ client }) => client?.close().catch(() => {})))
    // one that was only about to start sees that it is not wanted
    await Promise.all(links.map(({ ready }) => ready))
  }

  /** Make the links those of the servers that are on. One that was lost is made again; one that failed waits for the person. */
  private async sync(): Promise<McpServer[]> {
    const servers = await this.settings.mcpServers()
    if (this.disposed) return servers
    const on = servers.filter(({ enabled }) => enabled)
    for (const name of this.links.keys()) if (!on.some((server) => server.name === name)) this.drop(name)
    for (const server of on) if ((this.links.get(server.name)?.status ?? 'idle') === 'idle') this.connect(server)
    return servers
  }

  private drop(name: string): void {
    const link = this.links.get(name)
    this.links.delete(name)
    void link?.client?.close().catch(() => {})
  }

  private connect(server: McpServer): void {
    const link: Link = { server, status: 'connecting', tools: [], shown: [], ready: Promise.resolve() }
    this.links.set(server.name, link)
    link.ready = this.open(link).then(
      () => void (link.status = 'connected'),
      (error: unknown) => {
        link.status = 'failed'
        link.error = error instanceof Error ? error.message : String(error)
        void link.client?.close().catch(() => {})
      },
    )
    void link.ready.then(() => this.links.get(server.name) === link && this.changed())
    this.changed()
  }

  private async open(link: Link): Promise<void> {
    const { server } = link
    const { Client } = await import('@modelcontextprotocol/sdk/client/index.js')
    const client = new Client({ name: 'Topos', version: '1.0.0' })
    link.client = client
    const { transport, said } = await openTransport(server.connection, this.vault, this.fetch)
    // changed or taken away meanwhile: closing the client would not have stopped a program it does not know of yet
    const unwanted = () => this.links.get(server.name) !== link
    if (unwanted()) return
    try {
      await client.connect(transport, { timeout: CONNECT_TIMEOUT })
      if (unwanted()) return void (await client.close())
      client.onclose = () => {
        if (this.links.get(server.name) !== link || link.status !== 'connected') return
        Object.assign(link, { status: 'idle', tools: [] })
        this.changed()
      }
      await this.readTools(link, client)
    } catch (error) {
      const output = said().trim()
      if (!output) throw error
      throw new Error(`${error instanceof Error ? error.message : String(error)}\n${output}`, { cause: error })
    }
    const { ToolListChangedNotificationSchema } = await import('@modelcontextprotocol/sdk/types.js')
    client.setNotificationHandler(ToolListChangedNotificationSchema, async () => {
      await this.readTools(link, client)
      this.changed()
    })
  }

  private async readTools(link: Link, client: Client): Promise<void> {
    if (!client.getServerCapabilities()?.tools) return
    const tools = []
    let cursor: string | undefined
    do {
      const page = await client.listTools(cursor ? { cursor } : {})
      tools.push(...page.tools)
      cursor = page.nextCursor
    } while (cursor)
    const { name: server } = link.server
    link.shown = tools.map(({ name, title, annotations, description }) => ({
      name: mcpToolName(server, name),
      title: title ?? annotations?.title ?? name,
      description: description ?? '',
    }))
    // what a server says of its tools being harmless is its own word: none of them counts as only looking
    link.tools = tools.map(({ name, description, inputSchema }) => ({
      name: mcpToolName(server, name),
      description: description ?? name,
      parameters: inputSchema as ToposTool['parameters'],
      async run(input, signal) {
        const options = { signal, timeout: CALL_TIMEOUT, resetTimeoutOnProgress: true }
        const result = (await client.callTool({ name, arguments: input }, undefined, options)) as CallToolResult
        return { content: toContent(result), details: {}, ...(result.isError ? { isError: true } : {}) }
      },
    }))
  }
}

function toContent({ content, structuredContent }: CallToolResult) {
  const parts = content.map((part) => {
    if (part.type === 'image') return { type: 'image' as const, data: part.data, mimeType: part.mimeType }
    if (part.type === 'text') return { type: 'text' as const, text: part.text }
    if (part.type === 'resource' && 'text' in part.resource) return { type: 'text' as const, text: part.resource.text }
    if (part.type === 'resource_link') return { type: 'text' as const, text: `${part.name}: ${part.uri}` }
    return { type: 'text' as const, text: `[${part.type}]` }
  })
  if (parts.length === 0) parts.push({ type: 'text', text: structuredContent ? JSON.stringify(structuredContent) : 'Done.' })
  return parts
}

/** `said` is the end of what a program wrote about itself: why it did not start is there. */
async function openTransport(
  connection: McpConnection,
  vault: string,
  fetch: typeof globalThis.fetch,
): Promise<{ transport: Transport; said: () => string }> {
  const silent = () => ''
  if (connection.transport === 'stdio') {
    const { StdioClientTransport } = await import('@modelcontextprotocol/sdk/client/stdio.js')
    const shell = Object.entries(await loadLoginShellEnvironment()).filter((entry): entry is [string, string] => entry[1] !== undefined)
    const { command, args = [], env, cwd } = connection
    const transport = new StdioClientTransport({
      command,
      args,
      env: { ...Object.fromEntries(shell), ...env },
      cwd: cwd ?? vault,
      stderr: 'pipe',
    })
    let said = ''
    transport.stderr?.on('data', (part: Buffer) => (said = (said + part.toString()).slice(-2000)))
    return { transport, said: () => said }
  }
  if (connection.transport === 'ws') {
    const { WebSocketClientTransport } = await import('@modelcontextprotocol/sdk/client/websocket.js')
    return { transport: new WebSocketClientTransport(new URL(connection.url)), said: silent }
  }
  const { transport, url, headers = {} } = connection
  if (transport === 'sse') {
    const { SSEClientTransport } = await import('@modelcontextprotocol/sdk/client/sse.js')
    return { transport: new SSEClientTransport(new URL(url), { fetch, requestInit: { headers } }), said: silent }
  }
  const { StreamableHTTPClientTransport } = await import('@modelcontextprotocol/sdk/client/streamableHttp.js')
  return { transport: new StreamableHTTPClientTransport(new URL(url), { fetch, requestInit: { headers } }) as Transport, said: silent }
}
