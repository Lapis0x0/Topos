import { randomUUID } from 'node:crypto'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { Context } from '@topos/cordis'
import type {} from '@topos/core/host'
import type { CliToolAnswer, CliTools, RecordedEdit, ToolEndpoint } from '../../core/cli-runtime/cli-host.ts'
import { createToolServer } from './mcp-server.ts'

/** The agents work with absolute paths, the tools with those of the vault. */
export function inVault(vaultPath: string, input: Record<string, unknown>): Record<string, unknown> {
  const { path } = input
  const root = `${vaultPath}/`
  return typeof path === 'string' && path.startsWith(root) ? { ...input, path: path.slice(root.length) } : input
}

/**
 * The tools of `ctx.agentTools`, as the CLIs take them: called one by one, or
 * as an MCP server on this machine. The server starts with the first CLI that
 * needs it, and answers only those that were given the key.
 */
export class ToolBox implements CliTools {
  private readonly headers = { Authorization: `Bearer ${randomUUID()}` }
  private server: Promise<Server> | null = null
  private disposed = false

  constructor(
    private readonly ctx: Context,
    private readonly vaultPath: string,
    private readonly onEdit: (edit: RecordedEdit) => Promise<void>,
  ) {}

  list() {
    return this.ctx.agentTools.list()
  }

  async call(name: string, input: unknown): Promise<CliToolAnswer> {
    const tool = this.list().find((candidate) => candidate.name === name)
    if (!tool) return { text: `There is no tool named ${name}.`, isError: true }
    try {
      const { text, isError, edits = [] } = await tool.run(inVault(this.vaultPath, (input ?? {}) as Record<string, unknown>))
      for (const { path, before, after } of edits) await this.onEdit({ path, beforeContent: before, afterContent: after })
      return { text, isError }
    } catch (error) {
      this.ctx.logger('agent').warn('the tool %s failed: %s', name, error)
      return { text: error instanceof Error ? error.message : String(error), isError: true }
    }
  }

  async serve(): Promise<ToolEndpoint> {
    if (this.disposed) throw new Error('The tools are no longer served.')
    this.server ??= this.listen()
    const { port } = (await this.server).address() as AddressInfo
    return { url: `http://127.0.0.1:${port}/mcp`, headers: this.headers }
  }

  async dispose(): Promise<void> {
    this.disposed = true
    const server = await this.server
    server?.closeAllConnections()
    server?.close()
  }

  private listen(): Promise<Server> {
    return new Promise((resolve, reject) => {
      const server = createServer((request, response) => void this.answer(request, response))
      server.once('error', reject)
      server.listen(0, '127.0.0.1', () => resolve(server))
    })
  }

  private async answer(request: IncomingMessage, response: ServerResponse): Promise<void> {
    if (request.headers.authorization !== this.headers.Authorization) return void response.writeHead(401).end()
    // each request is answered by itself: nothing is kept between them, and there is nothing to listen for
    if (request.method !== 'POST') return void response.writeHead(405).end()
    try {
      const { StreamableHTTPServerTransport } = await import('@modelcontextprotocol/sdk/server/streamableHttp.js')
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
      const server = await createToolServer(this)
      response.once('close', () => void server.close())
      await server.connect(transport)
      await transport.handleRequest(request, response)
    } catch (error) {
      this.ctx.logger('agent').warn(error)
      if (!response.headersSent) response.writeHead(500).end()
    }
  }
}
