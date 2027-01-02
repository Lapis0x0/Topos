import { fuseRrfHybrid, type SuperSearchResult } from '../domain/hybridSearch.ts'
import { aggregateSearchResults, type AggregatedSearchResult } from '../domain/searchResultAggregation.ts'
import type { ChunkHit } from '../domain/types.ts'

const SNIPPET_RADIUS = 120
const SNIPPET_CHARS = 500

const squeeze = (text: string) => text.replace(/\s+/g, ' ').trim()

const tokensOf = (query: string) => [...new Set(query.toLowerCase().split(/\s+/).filter(Boolean))]

const match = (source: string, tokens: string[]) => {
  let matched = 0
  let first = Number.MAX_SAFE_INTEGER
  let length = 0
  for (const token of tokens) {
    const at = source.indexOf(token)
    if (at < 0) continue
    matched++
    if (at < first) [first, length] = [at, token.length]
  }
  return matched === 0 ? null : { matched, first, length }
}

/** The files whose text holds some of the query's words, those with most of them first. */
export function keywordResults(
  query: string,
  files: readonly string[],
  textOf: (path: string) => string | null,
  limit: number,
): SuperSearchResult[] {
  const tokens = tokensOf(query)
  return files
    .flatMap((path) => {
      const content = textOf(path)
      if (content === null) return []
      const found = match(content.toLowerCase(), tokens)
      return found ? [{ path, content, ...found }] : []
    })
    .sort((a, b) => b.matched - a.matched || a.first - b.first || a.path.localeCompare(b.path))
    .slice(0, limit)
    .map(({ path, content, first, length }) => {
      const line = content.slice(0, first).split('\n').length
      const start = Math.max(0, first - SNIPPET_RADIUS)
      const end = Math.min(content.length, first + length + SNIPPET_RADIUS)
      const snippet = `${start > 0 ? '…' : ''}${squeeze(content.slice(start, end))}${end < content.length ? '…' : ''}`
      return { kind: 'content' as const, path, line, startLine: line, endLine: line, snippet, source: 'keyword' as const }
    })
}

const pathResults = (query: string, files: readonly string[]): SuperSearchResult[] => {
  const tokens = tokensOf(query)
  return files.filter((path) => match(path.toLowerCase(), tokens)).map((path) => ({ kind: 'file', path, source: 'keyword' }))
}

export const semanticResults = (hits: ChunkHit[]): SuperSearchResult[] =>
  hits.map(({ path, content, metadata, similarity }) => {
    const text = squeeze(content)
    return {
      kind: 'content',
      path,
      line: metadata.page ?? metadata.startLine,
      startLine: metadata.page ?? metadata.startLine,
      endLine: metadata.page ?? metadata.endLine,
      page: metadata.page,
      snippet: text.length > SNIPPET_CHARS ? `${text.slice(0, SNIPPET_CHARS)}…` : text,
      similarity,
      source: 'rag',
    }
  })

/** Vector and keyword results fused into one list of files with their best passages. */
export function hybridResults(options: {
  query: string
  /** `null`: no index to search, keywords only. */
  semantic: ChunkHit[] | null
  files: readonly string[]
  textOf: (path: string) => string | null
  limit: number
}): AggregatedSearchResult[] {
  const { query, semantic, files, textOf, limit } = options
  const keyword = keywordResults(query, files, textOf, limit)
  const results = semantic
    ? fuseRrfHybrid({
        pathResults: pathResults(query, files),
        keywordResults: keyword,
        ragResults: semanticResults(semantic),
        maxResults: limit,
      })
    : keyword
  return aggregateSearchResults({ results, maxResults: limit })
}
