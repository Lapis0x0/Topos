/**
 * What the metadata index knows about one file. Offsets are positions in the
 * file's text as its extractor decoded it; the same extractor uses them to
 * rewrite links, so the two always agree.
 */
export interface FileMetadata {
  links: LinkRef[]
  headings: HeadingRef[]
  blocks: BlockRef[]
  /** Tags without the `#`, in order of first appearance, duplicates removed. */
  tags: string[]
  /** Top-level frontmatter properties as written (scalars as strings, lists as string arrays); null without frontmatter. */
  frontmatter: Record<string, string | string[]> | null
  /** The file's searchable text. */
  text: string
}

/**
 * One link in a file.
 *
 * - `wikilink`: `[[target]]`; `embed`: `![[target]]`. The link resolves by name (Obsidian's rules).
 * - `markdown`: `[text](target)`; `image`: `![alt](target)`. The link is a path relative to the file's folder.
 * - `path`: the target's whole path in the vault, as a whiteboard names the file a card shows.
 */
export interface LinkRef {
  kind: 'wikilink' | 'embed' | 'markdown' | 'image' | 'path'
  /** The target as written, decoded, including any `#heading` or `#^block` part. */
  link: string
  /** Where the target text is (what a rename rewrites). */
  from: number
  to: number
}

export interface HeadingRef {
  text: string
  level: number
  from: number
}

export interface BlockRef {
  /** The id without the `^`. */
  id: string
  /** Where the block starts and where it ends (at the end of its `^id`). */
  from: number
  to: number
}

export function emptyMetadata(text = ''): FileMetadata {
  return { links: [], headings: [], blocks: [], tags: [], frontmatter: null, text }
}

/** A replacement of `[from, to)` in an extractor's decoded text. */
export interface TextEdit {
  from: number
  to: number
  insert: string
}

/** A link and the vault file it resolves to (null when it resolves to nothing). */
export interface ResolvedLink {
  link: LinkRef
  target: string | null
}

/** The files that link to a file, with the links. */
export interface Backlink {
  source: string
  links: LinkRef[]
  /** The lines of `source` the links are on, with the links' ranges marked. */
  lines: SearchLine[]
}

/** The lines `ranges` (offsets in `text`) fall on, with the ranges made relative to their line. */
export function linesAround(text: string, ranges: readonly { from: number; to: number }[]): SearchLine[] {
  const lines = new Map<number, SearchLine>()
  for (const { from, to } of [...ranges].sort((a, b) => a.from - b.from)) {
    const start = text.lastIndexOf('\n', from - 1) + 1
    const end = text.indexOf('\n', from)
    const stop = end < 0 ? text.length : end
    let line = 0
    for (let i = text.indexOf('\n'); i >= 0 && i < start; i = text.indexOf('\n', i + 1)) line++
    const entry = lines.get(line) ?? { line, text: text.slice(start, stop).replace(/\r$/, ''), ranges: [] }
    entry.ranges.push([from - start, Math.min(to, stop) - start])
    lines.set(line, entry)
  }
  return [...lines.values()]
}

/** One line of a file that matches a search, with where the terms are in it. */
export interface SearchLine {
  /** 0-based line number. */
  line: number
  text: string
  /** `[from, to)` of each term occurrence in `text`. */
  ranges: [number, number][]
}

/** A file that matches a search. */
export interface SearchResult {
  path: string
  /** Whether the file's path itself contains every term. */
  nameMatch: boolean
  /** The matching lines (at most a few per file). */
  lines: SearchLine[]
  /** How many term occurrences the file has in all. */
  count: number
}

/**
 * The terms of a search query: words separated by spaces, or a "quoted
 * phrase", lower-cased. Empty when the query has none.
 */
export function searchTerms(query: string): string[] {
  const terms: string[] = []
  for (const match of query.matchAll(/"([^"]*)"|(\S+)/g)) {
    const term = (match[1] ?? match[2] ?? '').trim().toLowerCase()
    if (term) terms.push(term)
  }
  return terms
}

/**
 * Search one file: it matches when every term is in its text or its path.
 * Returns null otherwise.
 */
export function searchFile(path: string, text: string, terms: readonly string[], maxLines = 5): SearchResult | null {
  if (terms.length === 0) return null
  const lowerPath = path.toLowerCase()
  const lowerText = text.toLowerCase()
  if (!terms.every((term) => lowerText.includes(term) || lowerPath.includes(term))) return null
  const nameMatch = terms.every((term) => lowerPath.includes(term))
  const lines: SearchLine[] = []
  let count = 0
  let start = 0
  for (let line = 0; start <= text.length; line++) {
    const end = text.indexOf('\n', start)
    const stop = end < 0 ? text.length : end
    const lower = lowerText.slice(start, stop)
    const ranges: [number, number][] = []
    for (const term of terms) {
      for (let at = lower.indexOf(term); at >= 0; at = lower.indexOf(term, at + term.length)) ranges.push([at, at + term.length])
    }
    if (ranges.length) {
      count += ranges.length
      if (lines.length < maxLines)
        lines.push({ line, text: text.slice(start, stop).replace(/\r$/, ''), ranges: ranges.sort((a, b) => a[0] - b[0]) })
    }
    if (end < 0) break
    start = end + 1
  }
  return { path, nameMatch, lines, count }
}

/** The aliases in a file's frontmatter: a list, or names separated by commas. */
export function aliasesOf(meta: Pick<FileMetadata, 'frontmatter'>): string[] {
  const value = meta.frontmatter?.aliases ?? meta.frontmatter?.alias
  const list = Array.isArray(value) ? value : (value ?? '').replace(/^\[|\]$/g, '').split(',')
  return list.map((alias) => alias.trim().replace(/^(["'])(.*)\1$/, '$2')).filter(Boolean)
}

/** The metadata operations, the same on the host and the client. */
export interface MetadataApi {
  /** The metadata of one file, or null when no extractor handles it (or it does not exist). */
  get(path: string): Promise<FileMetadata | null>
  /** Every link in `path` with what it resolves to. */
  resolvedLinks(path: string): Promise<ResolvedLink[]>
  /** The files that link to `path`. */
  backlinks(path: string): Promise<Backlink[]>
  /** Every tag in the vault with the number of files that have it. */
  tags(): Promise<{ tag: string; count: number }[]>
  /** The other names files give themselves in their frontmatter (`aliases` or `alias`); only files that have some. */
  aliases(): Promise<{ path: string; aliases: string[] }[]>
  /** Files whose text or path contains every term of `query`, best first, each with up to `lines` matching lines (default 5). */
  search(query: string, options?: { limit?: number; lines?: number }): Promise<SearchResult[]>
}
