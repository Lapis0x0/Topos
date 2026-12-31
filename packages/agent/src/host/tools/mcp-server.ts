import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { CliTools } from '../../core/cli-runtime/cli-host.ts'
import { changesFiles } from '../../core/cli-runtime/own-tools.ts'

/** The name the CLIs know the tools under. */
export const TOOL_SERVER = 'topos'

/** An MCP server offering the tools. */
export async function createToolServer(tools: CliTools): Promise<McpServer> {
  const [{ McpServer }, { CallToolRequestSchema, ListToolsRequestSchema }] = await Promise.all([
    import('@modelcontextprotocol/sdk/server/mcp.js'),
    import('@modelcontextprotocol/sdk/types.js'),
  ])
  const server = new McpServer({ name: TOOL_SERVER, title: 'Topos', version: '1.0.0' }, { capabilities: { tools: {} } })
  // the tools bring JSON Schemas, which the server's own `registerTool` does not take
  server.server.setRequestHandler(ListToolsRequestSchema, () => ({
    tools: tools.list().map(({ name, description, input, kind }) => ({
      name,
      description,
      inputSchema: input as { type: 'object' },
      annotations: { readOnlyHint: !changesFiles(kind), destructiveHint: false, openWorldHint: false },
    })),
  }))
  server.server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
    const { text, isError } = await tools.call(params.name, params.arguments)
    return { content: [{ type: 'text' as const, text }], isError }
  })
  return server
}
