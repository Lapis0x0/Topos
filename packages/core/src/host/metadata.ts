import { Service, type Context } from '@topos/cordis'
import {
  extname,
  inspectRegistrations,
  isHiddenPath,
  isWithin,
  resolveLinkpath,
  resolveMarkdownTarget,
  splitLinktext,
  type Backlink,
  type FileMetadata,
  type FsChange,
  type LinkRef,
  aliasesOf,
  type MetadataApi,
  type ResolvedLink,
  type SearchResult,
  searchFile,
  linesAround,
  searchTerms,
  type TextEdit,
} from '../shared/index.ts'

declare module '@topos/cordis' {
  interface Context {
    metadata: MetadataIndex
  }

  interface Events {
    /** The metadata of these paths changed or was removed. */
    'metadata/changed'(paths: string[]): void
  }
}

/**
 * Reads one file format's metadata. The plugin that owns a format registers
 * its extractor; core knows no format itself.
 */
export interface MetadataExtractor {
  id: string
  /** Lower-case extensions without the dot. */
  extensions: readonly string[]
  /** Read the file's metadata from its bytes. */
  extract(bytes: Uint8Array, path: string): FileMetadata | Promise<FileMetadata>
  /**
   * Apply edits (in the offsets `extract` reported) and return the new bytes,
   * keeping everything else byte for byte. Needed for links to be updated
   * when their target is renamed.
   */
  rewrite?(bytes: Uint8Array, edits: readonly TextEdit[]): Uint8Array
}

interface Entry {
  mtime: number
  size: number
  extractor: string
  meta: FileMetadata
}

interface CacheFile {
  version: 1
  extractors: string[]
  entries: Record<string, Entry>
}

export interface MetadataIndexConfig {
  /** Write the index to `.topos/cache/metadata.json` so the next start only re-reads changed files. Default true. */
  cache?: boolean
  /** Files read in parallel while indexing. Default 16. */
  concurrency?: number
}

const CACHE_PATH = '.topos/cache/metadata.json'

/**
 * The vault's metadata index (`ctx.metadata`): links, headings, blocks, tags
 * and frontmatter of every file some extractor understands, kept current from
 * `fs/changed`, plus the list of all files for link resolution.
 *
 * On start it reuses cached entries whose size and modification time are
 * unchanged and reads only the rest, so a large vault does not have to be
 * re-read every time.
 */
export class MetadataIndex extends Service implements MetadataApi {
  static inject = ['fs']

  private extractors: MetadataExtractor[] = []
  private entries = new Map<string, Entry>()
  private files: string[] = []
  private resolvedCache?: Map<string, ResolvedLink[]>
  private saveTimer?: ReturnType<typeof setTimeout>
  private queue: Promise<void> = Promise.resolve()
  /**
   * Entries not in the live index that are still worth keeping: read from the
   * cache file at start, or set aside when their extractor unloaded (as every
   * plugin does at shutdown). Reused for files whose size and time are unchanged.
   */
  private cached = new Map<string, Entry>()
  /** Resolves once the first full index is built. */
  ready: Promise<void>
  private markReady!: () => void

  constructor(
    ctx: Context,
    private config: MetadataIndexConfig = {},
  ) {
    super(ctx, 'metadata')
    this.ready = new Promise((done) => (this.markReady = done))
    ctx.on('fs/changed', (changes) => this.enqueue(() => this.apply(changes)))
  }

  async *[Service.init]() {
    this.enqueue(() => this.rebuild())
    yield async () => {
      clearTimeout(this.saveTimer)
      await this.queue
      if (this.saveTimer !== undefined) await this.saveCache()
    }
  }

  [inspectRegistrations]() {
    return this.extractors.map((e) => e.id)
  }

  /** Register a format's extractor. Files of its extensions are (re)indexed; unloading the caller removes it. */
  registerExtractor(extractor: MetadataExtractor): () => void {
    return this.ctx.effect(() => {
      this.extractors = [...this.extractors, extractor]
      this.enqueue(() => this.reindexExtensions(extractor.extensions))
      return () => {
        this.extractors = this.extractors.filter((e) => e !== extractor)
        this.enqueue(() => this.reindexExtensions(extractor.extensions))
      }
    }, `metadata.registerExtractor(${extractor.id})`) as () => void
  }

  /** Re-read every file with one of `extensions` (an extractor's syntax changed). */
  reindex(extensions: readonly string[]): void {
    this.enqueue(() => this.reindexExtensions(extensions))
  }

  /** The extractor for `path`, if any. */
  extractorFor(path: string): MetadataExtractor | undefined {
    const ext = extname(path)
    for (let i = this.extractors.length - 1; i >= 0; i--) if (this.extractors[i]!.extensions.includes(ext)) return this.extractors[i]
    return undefined
  }

  /** Every file in the vault (indexed or not), sorted. */
  allFiles(): readonly string[] {
    return this.files
  }

  /** Wait until every change seen so far is indexed. */
  async settled(): Promise<void> {
    await this.ready
    await this.queue
  }

  async get(path: string): Promise<FileMetadata | null> {
    await this.settled()
    return this.entries.get(path)?.meta ?? null
  }

  /** The text of `path` as last indexed: while a change of it is being told, still the one before. */
  indexedText(path: string): string | null {
    return this.entries.get(path)?.meta.text ?? null
  }

  /** Resolve a link written in `sourcePath`, by its kind. */
  resolveLink(link: LinkRef, sourcePath: string): string | null {
    if (link.kind === 'path') return this.files.includes(link.link) ? link.link : null
    if (link.kind === 'markdown' || link.kind === 'image') {
      const target = resolveMarkdownTarget(link.link, sourcePath)
      if (target === null) return null
      try {
        return this.files.includes(target) ? target : this.files.includes(decodeURI(target)) ? decodeURI(target) : null
      } catch {
        return null
      }
    }
    return resolveLinkpath(splitLinktext(link.link).linkpath, sourcePath, this.files)
  }

  async resolvedLinks(path: string): Promise<ResolvedLink[]> {
    await this.settled()
    return this.resolved().get(path) ?? []
  }

  async backlinks(path: string): Promise<Backlink[]> {
    await this.settled()
    const result: Backlink[] = []
    for (const [source, links] of this.resolved()) {
      const matching = links.filter((l) => l.target !== null && isWithin(l.target, path)).map((l) => l.link)
      if (matching.length) result.push({ source, links: matching, lines: linesAround(this.entries.get(source)?.meta.text ?? '', matching) })
    }
    return result.sort((a, b) => (a.source < b.source ? -1 : 1))
  }

  async tags(): Promise<{ tag: string; count: number }[]> {
    await this.settled()
    const counts = new Map<string, number>()
    for (const entry of this.entries.values()) for (const tag of entry.meta.tags) counts.set(tag, (counts.get(tag) ?? 0) + 1)
    return [...counts].map(([tag, count]) => ({ tag, count })).sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag))
  }

  async aliases(): Promise<{ path: string; aliases: string[] }[]> {
    await this.settled()
    return [...this.entries].flatMap(([path, { meta }]) => {
      const aliases = aliasesOf(meta)
      return aliases.length > 0 ? [{ path, aliases }] : []
    })
  }

  async search(query: string, options: { limit?: number; lines?: number } = {}): Promise<SearchResult[]> {
    await this.settled()
    const terms = searchTerms(query)
    if (terms.length === 0) return []
    const results: SearchResult[] = []
    for (const path of this.files) {
      const result = searchFile(path, this.entries.get(path)?.meta.text ?? '', terms, options.lines)
      if (result) results.push(result)
    }
    results.sort((a, b) => Number(b.nameMatch) - Number(a.nameMatch) || b.count - a.count || (a.path < b.path ? -1 : 1))
    return results.slice(0, options.limit ?? 200)
  }

  /** Re-read one file now (used before rewriting its links). */
  async refresh(path: string): Promise<FileMetadata | null> {
    await this.indexFile(path)
    return this.entries.get(path)?.meta ?? null
  }

  private resolved(): Map<string, ResolvedLink[]> {
    if (!this.resolvedCache) {
      this.resolvedCache = new Map()
      for (const [source, entry] of this.entries) {
        this.resolvedCache.set(
          source,
          entry.meta.links.map((link) => ({ link, target: this.resolveLink(link, source) })),
        )
      }
    }
    return this.resolvedCache
  }

  private enqueue(task: () => Promise<void>): void {
    this.queue = this.queue.then(task).catch((error: unknown) => this.ctx.logger('metadata').warn(error))
  }

  private async rebuild(): Promise<void> {
    const listing = await this.ctx.fs.list()
    this.files = listing.filter((e) => e.kind === 'file').map((e) => e.path)
    const cacheFile = this.config.cache === false ? null : await this.loadCache()
    this.cached = new Map(Object.entries(cacheFile?.entries ?? {}))
    const stats = new Map(listing.map((e) => [e.path, e]))
    const todo: string[] = []
    for (const path of this.files) {
      const extractor = this.extractorFor(path)
      if (!extractor) continue
      if (!this.reuse(path, extractor, stats.get(path)!)) todo.push(path)
    }
    await this.parallel(todo, (path) => this.indexFile(path, false))
    this.resolvedCache = undefined
    this.markReady()
    if (todo.length || !cacheFile) this.scheduleSave()
    this.notify([...this.entries.keys()])
  }

  private async reindexExtensions(extensions: readonly string[]): Promise<void> {
    await this.ready
    const paths = this.files.filter((path) => extensions.includes(extname(path)))
    await this.parallel(paths, (path) => this.indexFile(path, false, true))
    this.resolvedCache = undefined
    this.scheduleSave()
    this.notify(paths)
  }

  private async apply(changes: FsChange[]): Promise<void> {
    await this.ready
    const touched = new Set<string>()
    let relist = false
    for (const change of changes) {
      if (isHiddenPath(change.path)) continue
      if (change.kind === 'delete') {
        this.dropUnder(change.path, touched)
      } else if (change.kind === 'rename' && change.oldPath !== undefined) {
        this.dropUnder(change.oldPath, touched)
        if (change.entryKind === 'directory') relist = true
        else {
          this.addFile(change.path)
          touched.add(change.path)
        }
      } else if (change.entryKind === 'file') {
        this.addFile(change.path)
        touched.add(change.path)
      } else if (change.kind === 'create') relist = true
    }
    if (relist) {
      const listing = await this.ctx.fs.list()
      const now = listing.filter((e) => e.kind === 'file').map((e) => e.path)
      for (const path of now) if (!this.files.includes(path)) touched.add(path)
      this.files = now
    }
    await this.parallel(
      [...touched].filter((p) => this.files.includes(p)),
      (path) => this.indexFile(path, false),
    )
    this.resolvedCache = undefined
    if (touched.size) {
      this.scheduleSave()
      this.notify([...touched])
    }
  }

  private addFile(path: string): void {
    if (this.files.includes(path)) return
    this.files = [...this.files, path].sort()
  }

  private dropUnder(path: string, touched: Set<string>): void {
    this.files = this.files.filter((file) => !isWithin(file, path))
    for (const key of [...this.entries.keys()]) {
      if (!isWithin(key, path)) continue
      this.entries.delete(key)
      touched.add(key)
    }
  }

  /** Take a file's entry from the start-up cache when its size, time and extractor are unchanged. */
  private reuse(path: string, extractor: MetadataExtractor, stat: { mtime: number; size: number }): boolean {
    const cached = this.cached.get(path)
    if (!cached || cached.extractor !== extractor.id || cached.mtime !== stat.mtime || cached.size !== stat.size) return false
    this.entries.set(path, cached)
    return true
  }

  private async indexFile(path: string, invalidate = true, useCache = false): Promise<void> {
    const extractor = this.extractorFor(path)
    if (!extractor) {
      const entry = this.entries.get(path)
      if (entry) this.cached.set(path, entry)
      this.entries.delete(path)
      return
    }
    try {
      const stat = await this.ctx.fs.stat(path)
      if (!stat || stat.kind !== 'file') {
        this.entries.delete(path)
        return
      }
      if (useCache && this.reuse(path, extractor, stat)) return
      const meta = await extractor.extract(await this.ctx.fs.read(path), path)
      this.entries.set(path, { mtime: stat.mtime, size: stat.size, extractor: extractor.id, meta })
    } catch (error) {
      this.entries.delete(path)
      this.ctx.logger('metadata').warn('could not index %s: %s', path, error)
    }
    if (invalidate) this.resolvedCache = undefined
  }

  private async parallel(paths: string[], run: (path: string) => Promise<void>): Promise<void> {
    let next = 0
    const worker = async () => {
      while (next < paths.length) await run(paths[next++]!)
    }
    await Promise.all(Array.from({ length: Math.min(this.config.concurrency ?? 16, paths.length) }, worker))
  }

  private notify(paths: string[]): void {
    if (paths.length) this.ctx.emit('metadata/changed', paths)
  }

  private async loadCache(): Promise<CacheFile | null> {
    try {
      const cache = JSON.parse(new TextDecoder().decode(await this.ctx.fs.read(CACHE_PATH))) as CacheFile
      return cache.version === 1 && typeof cache.entries === 'object' ? cache : null
    } catch {
      return null
    }
  }

  private scheduleSave(): void {
    if (this.config.cache === false) return
    clearTimeout(this.saveTimer)
    this.saveTimer = setTimeout(() => {
      this.saveTimer = undefined
      void this.saveCache()
    }, 1000)
  }

  private async saveCache(): Promise<void> {
    this.saveTimer = undefined
    const entries: Record<string, Entry> = {}
    const exists = new Set(this.files)
    for (const [path, entry] of this.cached) if (exists.has(path)) entries[path] = entry
    for (const [path, entry] of this.entries) entries[path] = entry
    const cache: CacheFile = { version: 1, extractors: this.extractors.map((e) => e.id), entries }
    try {
      await this.ctx.fs.write(CACHE_PATH, new TextEncoder().encode(JSON.stringify(cache)))
    } catch (error) {
      this.ctx.logger('metadata').warn('could not save the metadata cache: %s', error)
    }
  }
}
