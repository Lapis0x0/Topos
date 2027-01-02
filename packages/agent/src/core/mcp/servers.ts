/** Stands for a secret the host keeps. Sent back as it is, it leaves the secret unchanged. */
export const KEPT_SECRET = '••••••••'

export type McpConnection =
  | { transport: 'stdio'; command: string; args?: string[]; env?: Record<string, string>; cwd?: string }
  | { transport: 'http' | 'sse'; url: string; headers?: Record<string, string> }
  | { transport: 'ws'; url: string }

/** An MCP server of the agent that comes with Topos. It belongs to this machine, not to the vault: it may be a program to run. */
export interface McpServer {
  name: string
  enabled: boolean
  connection: McpConnection
}

export interface McpServerState {
  server: McpServer
  status: 'connecting' | 'connected' | 'failed' | 'idle' | 'disabled'
  error?: string
  /** `name` is the one the model knows the tool by. */
  tools: { name: string; title: string; description: string }[]
}

const TRANSPORTS: Readonly<Record<string, McpConnection['transport']>> = {
  stdio: 'stdio',
  http: 'http',
  'streamable-http': 'http',
  sse: 'sse',
  ws: 'ws',
  websocket: 'ws',
}

type Fields = Readonly<Record<string, unknown>>

const isFields = (value: unknown): value is Fields => typeof value === 'object' && value !== null && !Array.isArray(value)

/** What is wrong with a server's JSON; the settings say it in the person's language. */
export class McpConfigError extends Error {
  override name = 'McpConfigError'

  constructor(readonly code: 'several' | 'empty' | 'transport' | 'command' | 'url' | 'fields') {
    super(code)
  }
}

/**
 * Reads a server as the documentation of MCP servers writes them: the server
 * alone, or one or more in `mcpServers`, of which `name` picks one.
 */
export function readMcpJson(value: unknown, name = ''): { name?: string; connection: McpConnection } {
  if (!isFields(value)) throw new McpConfigError('fields')
  if (!isFields(value.mcpServers)) return { connection: readConnection(isFields(value.parameters) ? value.parameters : value) }
  const servers = Object.entries(value.mcpServers)
  if (servers.length === 0) throw new McpConfigError('empty')
  const picked = servers.find(([key]) => key === name) ?? (servers.length === 1 ? servers[0]! : null)
  if (!picked) throw new McpConfigError('several')
  return { name: picked[0], connection: readConnection(picked[1]) }
}

export function readConnection(value: unknown): McpConnection {
  if (!isFields(value)) throw new McpConfigError('fields')
  const named = value.transport ?? value.type
  const transport = named === undefined ? (value.url === undefined ? 'stdio' : 'http') : TRANSPORTS[String(named).trim().toLowerCase()]
  if (!transport) throw new McpConfigError('transport')
  if (transport === 'stdio') {
    const { command, args, env, cwd } = value
    if (typeof command !== 'string' || !command.trim()) throw new McpConfigError('command')
    if (args !== undefined && !(Array.isArray(args) && args.every((arg) => typeof arg === 'string'))) throw new McpConfigError('fields')
    return {
      transport,
      command: command.trim(),
      ...(args?.length ? { args: args as string[] } : {}),
      ...pairs('env', env),
      ...(typeof cwd === 'string' && cwd.trim() ? { cwd: cwd.trim() } : {}),
    }
  }
  const { url, headers } = value
  const protocols = transport === 'ws' ? ['ws:', 'wss:'] : ['http:', 'https:']
  if (typeof url !== 'string' || !URL.canParse(url.trim()) || !protocols.includes(new URL(url.trim()).protocol)) {
    throw new McpConfigError('url')
  }
  return transport === 'ws' ? { transport, url: url.trim() } : { transport, url: url.trim(), ...pairs('headers', headers) }
}

function pairs<K extends string>(key: K, value: unknown): { [_ in K]?: Record<string, string> } {
  if (value === undefined) return {}
  if (!isFields(value) || !Object.values(value).every((item) => typeof item === 'string')) throw new McpConfigError('fields')
  return Object.keys(value).length ? ({ [key]: value } as { [_ in K]: Record<string, string> }) : {}
}
