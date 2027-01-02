import type { AgentTool } from '@topos/core/host'
import type { AggregatedSearchResult } from '../domain/searchResultAggregation.ts'
import type { KnowledgeBase } from '../domain/types.ts'
import type { SearchOutcome } from './engine.ts'

/** The knowledge bases as told to the model, which picks one by these. */
export function describeKnowledgeBases(bases: readonly KnowledgeBase[]): string {
  const lines = bases.map(({ name, description }) => `- ${name}${description.trim() ? ` - ${description.trim()}` : ''}`)
  return `Available knowledge bases (pass the name to restrict the search to one; omit to merge the best results of all):\n${lines.join('\n')}`
}

function describe(result: AggregatedSearchResult): string {
  if (result.kind !== 'content_group') return result.path
  return [
    result.path,
    ...result.snippets.map(({ page, startLine, snippet }) => `  ${page ? `page ${page}` : `line ${startLine}`}: ${snippet ?? ''}`),
  ].join('\n')
}

export function searchTool(
  bases: readonly KnowledgeBase[],
  search: (query: string, options: { base?: string; limit?: number }) => Promise<SearchOutcome>,
): AgentTool {
  return {
    name: 'search_by_meaning',
    title: { en: 'Search by meaning', zh: '按意思搜索' },
    description: [
      'Search the notes in the knowledge bases by meaning and by keywords at once: finds passages about a topic even when they use other words than the query. Use it for questions about what the person knows or has written; use search_notes for exact words or names.',
      describeKnowledgeBases(bases),
    ].join('\n'),
    input: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'What to look for, as a phrase or question.' },
        knowledgeBase: { type: 'string', description: 'Name of the knowledge base to search.' },
        limit: { type: 'number', description: 'How many passages at most.' },
      },
      required: ['query'],
    },
    kind: 'search',
    run: async ({ query, knowledgeBase, limit }) => {
      if (typeof query !== 'string' || query.trim() === '') return { text: '"query" is required.', isError: true }
      try {
        const { results, fallback } = await search(query, {
          base: typeof knowledgeBase === 'string' ? knowledgeBase : undefined,
          limit: typeof limit === 'number' && limit >= 1 ? Math.min(Math.floor(limit), 100) : undefined,
        })
        const text = results.length === 0 ? `Nothing found for ${query}.` : results.map(describe).join('\n\n')
        return { text: fallback ? `${fallback}\n\n${text}` : text }
      } catch (error) {
        return { text: error instanceof Error ? error.message : String(error), isError: true }
      }
    },
  }
}
