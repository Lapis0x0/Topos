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
 */
export interface LinkRef {
  kind: 'wikilink' | 'embed' | 'markdown' | 'image'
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
  from: number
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
}
