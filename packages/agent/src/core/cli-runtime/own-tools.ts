/** What a call of a tool comes down to; `edit` and `create` are about the file its `path` names. */
export type OwnToolKind = 'read' | 'search' | 'edit' | 'create'

export const changesFiles = (kind: OwnToolKind): kind is 'edit' | 'create' => kind === 'edit' || kind === 'create'

/** One of the app's own tools, as the chat shows it. */
export interface OwnTool {
  name: string
  title: { en: string; zh: string }
  kind: OwnToolKind
}

let known: readonly OwnTool[] = []

/** The app's own tools, as the host last told. The same for every conversation, so the chat's components read them here. */
export const OWN_TOOLS = { list: () => known }

export function setOwnTools(tools: readonly OwnTool[]): void {
  known = tools
}

/**
 * One of the app's own tools under the name a CLI gives it. They all put the
 * server's name before the tool's, each in its way: `mcp__topos__read_board`
 * in Claude Code, `topos_read_board` in OpenCode, `topos: read_board`.
 */
export function findOwnTool<T extends { name: string }>(tools: { list(): readonly T[] } | undefined, name: string): T | undefined {
  const plain = name.replace(/^mcp_+/, '')
  return tools?.list().find((tool) => name === tool.name || new RegExp(`\\btopos[^a-z]+${tool.name}\\b`, 'i').test(plain))
}
