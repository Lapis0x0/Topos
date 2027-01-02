import { randomUUID } from 'node:crypto'
import { mkdir, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import { KEPT_SECRET, type McpConnection, type McpServer } from '../core/mcp/servers.ts'
import { DEFAULT_WEB_SEARCH, type WebSearchProvider, type WebSearchSettings } from '../core/web-search/types.ts'

interface Kept {
  mcpServers: McpServer[]
  webSearch: WebSearchSettings
}

/**
 * What the agent that comes with Topos is set to on this machine, in
 * `agent.json` of the data folder: programs it may start and keys. None of it
 * goes into the vault, and clients see `KEPT_SECRET` in place of each secret.
 */
export class LocalSettings {
  private kept: Promise<Kept> | null = null
  private writing: Promise<unknown> = Promise.resolve()

  constructor(
    private readonly dataDir: string,
    private readonly vault: string,
  ) {}

  read(): Promise<Kept> {
    return (this.kept ??= this.load())
  }

  async mcpServers(): Promise<McpServer[]> {
    return (await this.read()).mcpServers
  }

  /** Put `server` in the place of the one called `previous`, or at the end. */
  async saveMcpServer(previous: string | null, server: McpServer): Promise<void> {
    const name = server.name.trim()
    if (!name) throw new Error('The server needs a name.')
    await this.change((kept) => {
      const before = kept.mcpServers.find((known) => known.name === previous)
      if (kept.mcpServers.some((known) => known !== before && known.name === name)) throw new Error(`There is already a server ${name}.`)
      const next = { ...server, name, connection: withKeptSecrets(server.connection, before?.connection) }
      return {
        ...kept,
        mcpServers: before ? kept.mcpServers.map((known) => (known === before ? next : known)) : [...kept.mcpServers, next],
      }
    })
  }

  async removeMcpServer(name: string): Promise<void> {
    await this.change((kept) => ({ ...kept, mcpServers: kept.mcpServers.filter((server) => server.name !== name) }))
  }

  async enableMcpServer(name: string, enabled: boolean): Promise<void> {
    await this.change((kept) => ({
      ...kept,
      mcpServers: kept.mcpServers.map((server) => (server.name === name ? { ...server, enabled } : server)),
    }))
  }

  async webSearch(): Promise<WebSearchSettings> {
    return (await this.read()).webSearch
  }

  async saveWebSearch(next: WebSearchSettings): Promise<void> {
    await this.change((kept) => ({
      ...kept,
      webSearch: {
        ...next,
        providers: next.providers.map((provider) =>
          providerWithKeptSecrets(
            provider,
            kept.webSearch.providers.find(({ id }) => id === provider.id),
          ),
        ),
      },
    }))
  }

  private async load(): Promise<Kept> {
    try {
      const { mcpServers = [], webSearch } = JSON.parse(await readFile(join(this.dataDir, 'agent.json'), 'utf8')) as Partial<Kept>
      return { mcpServers, webSearch: { ...DEFAULT_WEB_SEARCH, ...webSearch } }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { mcpServers: [], webSearch: DEFAULT_WEB_SEARCH }
      this.kept = null
      throw error
    }
  }

  /** One change after another, each on what the last one left. */
  private change(make: (kept: Kept) => Kept): Promise<void> {
    const task = this.writing.then(async () => {
      const next = make(await this.read())
      await mkdir(this.dataDir, { recursive: true, mode: 0o700 })
      const inside = relative(await realpath(this.vault), await realpath(this.dataDir))
      if (inside !== '..' && !inside.startsWith(`..${sep}`)) throw new Error('The data folder is inside the vault.')
      // moved over the old one: never half a file, and never one with looser permissions than these
      const draft = join(this.dataDir, `.agent-${randomUUID()}`)
      try {
        await writeFile(draft, JSON.stringify(next, null, 2), { mode: 0o600 })
        await rename(draft, join(this.dataDir, 'agent.json'))
      } catch (error) {
        await rm(draft, { force: true })
        throw error
      }
      this.kept = Promise.resolve(next)
    })
    this.writing = task.catch(() => undefined)
    return task
  }
}

const mapValues = (record: Record<string, string>, map: (value: string, key: string) => string) =>
  Object.fromEntries(Object.entries(record).map(([key, value]) => [key, map(value, key)]))

const originOf = (url: string) => (URL.canParse(url) ? new URL(url).origin : url)

const reenter = (what: string) => new Error(`Enter ${what} again: it was given for another address.`)

// --- MCP servers ---

export const maskServer = (server: McpServer): McpServer => ({ ...server, connection: maskConnection(server.connection) })

function maskConnection(connection: McpConnection): McpConnection {
  const mask = (record: Record<string, string>) => mapValues(record, () => KEPT_SECRET)
  if (connection.transport === 'ws') return connection
  if (connection.transport === 'stdio') return connection.env ? { ...connection, env: mask(connection.env) } : connection
  return connection.headers ? { ...connection, headers: mask(connection.headers) } : connection
}

function withKeptSecrets(next: McpConnection, before: McpConnection | undefined): McpConnection {
  const fill = (given: Record<string, string>, kept: Record<string, string> | undefined) =>
    mapValues(given, (value, key) => {
      if (value !== KEPT_SECRET) return value
      const secret = kept?.[key]
      if (secret === undefined) throw reenter(key)
      return secret
    })
  if (next.transport === 'ws') return next
  if (next.transport === 'stdio')
    return next.env ? { ...next, env: fill(next.env, before?.transport === 'stdio' ? before.env : undefined) } : next
  const sameHost = before && 'url' in before && originOf(before.url) === originOf(next.url)
  return next.headers ? { ...next, headers: fill(next.headers, sameHost && 'headers' in before ? before.headers : undefined) } : next
}

// --- web search ---

const SECRETS = ['apiKey', 'password'] as const
const ADDRESSES = ['baseUrl', 'searchUrl', 'scrapeUrl'] as const

type Fields = Partial<Record<(typeof SECRETS)[number] | (typeof ADDRESSES)[number], string>>

export const maskWebSearch = (settings: WebSearchSettings): WebSearchSettings => ({
  ...settings,
  providers: settings.providers.map((provider) => {
    const fields = provider as Fields
    return { ...provider, ...Object.fromEntries(SECRETS.flatMap((key) => (fields[key] ? [[key, KEPT_SECRET]] : []))) }
  }),
})

function providerWithKeptSecrets(next: WebSearchProvider, before: WebSearchProvider | undefined): WebSearchProvider {
  const [given, kept] = [next as Fields, before as Fields | undefined]
  const moved = ADDRESSES.some((key) => originOf(given[key] ?? '') !== originOf(kept?.[key] ?? ''))
  const secrets = SECRETS.flatMap((key) => {
    if (given[key] !== KEPT_SECRET) return []
    if (moved || !kept?.[key]) throw reenter(key === 'apiKey' ? 'the API key' : 'the password')
    return [[key, kept[key]]]
  })
  return { ...next, ...Object.fromEntries(secrets) }
}
