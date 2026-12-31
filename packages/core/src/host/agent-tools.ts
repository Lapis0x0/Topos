import { Service, type Context } from '@topos/cordis'

/** What a tool answers the agent. */
export interface AgentToolResult {
  /** Read by the model. */
  text: string
  /** The call did nothing, and `text` says why, so that the model can put it right. */
  isError?: boolean
  /** The files the call changed, as they were and as they are. */
  edits?: AgentToolEdit[]
}

export interface AgentToolEdit {
  path: string
  /** `null`: the call created the file. */
  before: string | null
  after: string
}

/** What a call comes down to: `edit` changes the file its `path` names, `create` makes it; the others change nothing. */
export type AgentToolKind = 'read' | 'search' | 'edit' | 'create'

/** Something an AI agent can do in the vault besides reading and writing files. */
export interface AgentTool {
  /** Lower case with underscores; the model calls it by this name. */
  name: string
  /** What the person sees when the agent uses it. */
  title: { en: string; zh: string }
  /** For the model, in English: what it does and when to use it. */
  description: string
  /** JSON Schema of an object. The model may not keep to it, so `run` checks what it is given. */
  input: Record<string, unknown>
  kind: AgentToolKind
  run(input: Record<string, unknown>): Promise<AgentToolResult>
}

/**
 * The tools plugins offer to AI agents (`ctx.agentTools`). Whoever runs an
 * agent hands them over; a tool belongs to the plugin whose files or index it
 * works on, and goes with it.
 */
export class AgentTools extends Service {
  private readonly tools = new Map<string, AgentTool>()

  constructor(ctx: Context) {
    super(ctx, 'agentTools')
  }

  register(tool: AgentTool): () => void {
    return this.ctx.effect(() => {
      if (this.tools.has(tool.name)) throw new Error(`An agent tool named ${tool.name} is registered already`)
      this.tools.set(tool.name, tool)
      return () => {
        if (this.tools.get(tool.name) === tool) this.tools.delete(tool.name)
      }
    }, `agentTools.register(${tool.name})`) as () => void
  }

  list(): readonly AgentTool[] {
    return [...this.tools.values()]
  }
}

declare module '@topos/cordis' {
  interface Context {
    agentTools: AgentTools
  }
}

const SEARCH_LIMIT = 20

/** What the metadata index can tell an agent faster than reading every file: a search of the vault, and what links to a file. */
export function metadataAgentTools(ctx: Context) {
  ctx.agentTools.register({
    name: 'search_notes',
    title: { en: 'Search notes', zh: '搜索笔记' },
    description: [
      'Search the names and texts of every note, whiteboard and other text file in the vault. A file matches when it contains all the words; put words in "double quotes" to look for a phrase. Case does not matter, and there are no operators or regular expressions.',
      'Answers with the best matches first and the lines the words are on. Prefer it over grep for finding what the person has written about something.',
    ].join('\n'),
    input: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'The words to look for.' },
        limit: { type: 'number', description: `How many files at most. ${SEARCH_LIMIT} when left out.` },
      },
      required: ['query'],
    },
    kind: 'search',
    run: async ({ query, limit }) => {
      if (typeof query !== 'string' || query.trim() === '') return { text: '"query" is required.', isError: true }
      const results = await ctx.metadata.search(query, { limit: typeof limit === 'number' ? limit : SEARCH_LIMIT, lines: 3 })
      if (results.length === 0) return { text: `Nothing in the vault matches ${query}.` }
      return { text: results.map(({ path, lines }) => [path, ...lines.map(describeLine)].join('\n')).join('\n\n') }
    },
  })
  ctx.agentTools.register({
    name: 'backlinks',
    title: { en: 'Look up backlinks', zh: '查看反向链接' },
    description:
      'List the notes and whiteboards that link to a file, with the lines the links are on. Links are resolved as the app resolves them, so a [[link]] by name counts too.',
    input: {
      type: 'object',
      properties: { path: { type: 'string', description: 'Path of the file in the vault.' } },
      required: ['path'],
    },
    kind: 'search',
    run: async ({ path }) => {
      if (typeof path !== 'string' || (await ctx.fs.stat(path).catch(() => null)) === null) {
        return { text: `There is no file at "${String(path)}" in the vault.`, isError: true }
      }
      const links = await ctx.metadata.backlinks(path)
      if (links.length === 0) return { text: `Nothing links to ${path}.` }
      return { text: links.map(({ source, lines }) => [source, ...lines.map(describeLine)].join('\n')).join('\n\n') }
    },
  })
}
metadataAgentTools.inject = ['agentTools', 'metadata', 'fs']

/** A line can be a whole paragraph: enough of it to tell what it is about. */
const LINE_LENGTH = 300

function describeLine({ line, text }: { line: number; text: string }): string {
  return `  ${line + 1}: ${text.length > LINE_LENGTH ? `${text.slice(0, LINE_LENGTH)}…` : text}`
}
