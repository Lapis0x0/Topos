/** The tools the agent brings itself, in the groups they are switched on and off by. */
export const BUILTIN_TOOLS = [
  { id: 'read', group: 'files', tools: ['read', 'ls', 'find', 'grep'] },
  { id: 'edit', group: 'files', tools: ['write', 'edit'] },
  { id: 'bash', group: 'files', tools: ['bash'] },
  { id: 'web', group: 'web', tools: ['web_search', 'web_scrape'] },
  { id: 'todo', group: 'conversation', tools: ['todo_write'] },
  { id: 'ask', group: 'conversation', tools: ['ask_user_question'] },
] as const

export type BuiltinToolId = (typeof BUILTIN_TOOLS)[number]['id']
export type BuiltinToolName = (typeof BUILTIN_TOOLS)[number]['tools'][number]

export const isBuiltinTool = (name: string): name is BuiltinToolName =>
  BUILTIN_TOOLS.some(({ tools }) => (tools as readonly string[]).includes(name))

/** What a tool is switched on and off by: its group of `BUILTIN_TOOLS`, or its own name. */
export const toolSwitch = (name: string): string =>
  BUILTIN_TOOLS.find(({ tools }) => (tools as readonly string[]).includes(name))?.id ?? name

/** The name the model knows an MCP server's tool by. Providers take letters, digits, `_` and `-`, 64 at most. */
export function mcpToolName(server: string, tool: string): string {
  const name = `mcp__${server}__${tool}`.replace(/[^a-zA-Z0-9_-]/g, '_')
  if (name.length <= 64) return name
  // the end tells tools of one server apart better than the beginning
  return `${name.slice(0, 31)}__${name.slice(-31)}`
}
