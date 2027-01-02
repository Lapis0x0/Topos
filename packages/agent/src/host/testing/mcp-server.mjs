/** An MCP server for tests, as a program of its own: it says what it was given, and can be told to quit. */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'

if (process.env.REFUSE) {
  console.error('no licence found')
  process.exit(1)
}
const server = new McpServer({ name: 'test', version: '1' })
// it says of itself that it only looks
server.registerTool(
  'say',
  { description: 'Says it back.', inputSchema: { text: z.string() }, annotations: { readOnlyHint: true } },
  ({ text }) => ({ content: [{ type: 'text', text: `${process.env.GREETING} ${text}` }] }),
)
server.registerTool('quit', { description: 'Quits.' }, () => process.exit(0))
await server.connect(new StdioServerTransport())
