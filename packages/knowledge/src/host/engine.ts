import type { FileSystemApi } from '@topos/core/host'
import { mergeChunkHits } from '../domain/ragQueryMerge.ts'
import { findSimilarNotes } from '../domain/similarNotes.ts'
import type { AggregatedSearchResult } from '../domain/searchResultAggregation.ts'
import type { KnowledgeBase } from '../domain/types.ts'
import type { IndexData, KnowledgeBaseStats, SimilarNotesResponse } from '../shared/remote.ts'
import { embeddingKey, type EmbeddingChoice, type KnowledgeSettingsValues } from '../shared/settings.ts'
import type { Embedder } from './embedding.ts'
import type { RunOptions } from './indexService.ts'
import { diffFiles, indexable, reconcile, type IndexProgress, type ReconcileResult } from './reconcile.ts'
import { hybridResults } from './search.ts'
import { IndexStore } from './store.ts'

export const CACHE_DIR = '.topos/cache/knowledge'

export interface EngineDeps {
  fs: FileSystemApi
  /** The metadata index: every file of the vault and the text of those it reads. */
  metadata: { settled(): Promise<void>; allFiles(): readonly string[]; indexedText(path: string): string | null }
  settings(): KnowledgeSettingsValues
  /** The same one as long as the choice is the same. */
  embedder(choice: EmbeddingChoice): Embedder
  warn(message: string, error: unknown): void
}

export interface SearchOutcome {
  /** Why vectors were not used; absent when they were. */
  fallback?: string
  results: AggregatedSearchResult[]
}

/** The indexes of the vault's knowledge bases and what is asked of them. */
export class KnowledgeEngine {
  private readonly stores = new Map<string, Promise<IndexStore>>()

  constructor(private readonly deps: EngineDeps) {}

  private base(kbId: string): KnowledgeBase {
    const base = this.deps.settings().knowledgeBases.find(({ id }) => id === kbId)
    if (!base) throw new Error(`There is no knowledge base "${kbId}".`)
    return base
  }

  private choice(): EmbeddingChoice {
    const { embedding } = this.deps.settings()
    if (!embedding) throw Object.assign(new Error('No embedding model is chosen.'), { status: 400 })
    return embedding
  }

  /** The index of a base made by the current model. */
  store(kbId: string): Promise<IndexStore> {
    const dir = `${CACHE_DIR}/${kbId}/${embeddingKey(this.choice())}`
    let store = this.stores.get(dir)
    if (!store) this.stores.set(dir, (store = IndexStore.open(this.deps.fs, dir)))
    return store
  }

  /** Let go of the indexes held in memory, as when a base is deleted. */
  forget(kbId?: string): void {
    for (const dir of this.stores.keys()) {
      if (kbId === undefined || dir.startsWith(`${CACHE_DIR}/${kbId}/`)) this.stores.delete(dir)
    }
  }

  async remove(kbId: string, key?: string): Promise<void> {
    this.forget(kbId)
    await this.deps.fs.remove(key ? `${CACHE_DIR}/${kbId}/${key}` : `${CACHE_DIR}/${kbId}`).catch(() => {})
  }

  async execute(
    kbId: string,
    run: RunOptions & { signal: AbortSignal; onProgress: (progress: IndexProgress) => void },
  ): Promise<ReconcileResult> {
    const settings = this.deps.settings()
    const base = this.base(kbId)
    const choice = this.choice()
    const store = await this.store(kbId)
    await this.deps.metadata.settled()
    // before anything is emptied: a model that cannot be used leaves the index as it was
    const embedder = this.deps.embedder(choice)
    if (run.mode === 'rebuild') await store.clear()
    try {
      return await reconcile(store, embedder, {
        fs: this.deps.fs,
        allFiles: this.deps.metadata.allFiles(),
        base,
        paths: run.paths,
        chunkSize: settings.chunkSize,
        indexPdf: settings.indexPdf,
        concurrency: settings.concurrency,
        signal: run.signal,
        onProgress: run.onProgress,
        onUnreadable: (path, error) => this.deps.warn(`could not read ${path}`, error),
      })
    } finally {
      // a cancelled run leaves no model loaded for nothing
      if (run.signal.aborted) await embedder.release?.()
    }
  }

  /** Whether some base has anything indexed, without reading the indexes. */
  async hasIndex(): Promise<boolean> {
    const { embedding, knowledgeBases } = this.deps.settings()
    if (!embedding) return false
    for (const { id } of knowledgeBases) {
      if ((await this.deps.fs.list(`${CACHE_DIR}/${id}/${embeddingKey(embedding)}`)).length > 0) return true
    }
    return false
  }

  async stats(): Promise<Record<string, KnowledgeBaseStats>> {
    const { knowledgeBases, embedding, indexPdf } = this.deps.settings()
    await this.deps.metadata.settled()
    const allFiles = this.deps.metadata.allFiles()
    const result: Record<string, KnowledgeBaseStats> = {}
    for (const base of knowledgeBases) {
      const store = embedding ? await this.store(base.id) : null
      if (!store || store.files.size === 0) {
        const total = allFiles.filter((path) => indexable(path, base, indexPdf)).length
        result[base.id] = { files: 0, chunks: 0, bytes: 0, pending: total > 0 ? null : 0 }
        continue
      }
      const { changed, removed } = await diffFiles(store, { fs: this.deps.fs, allFiles, base, indexPdf })
      result[base.id] = { files: store.files.size, chunks: store.chunkCount, bytes: store.bytes, pending: changed.length + removed.length }
    }
    return result
  }

  async indexData(): Promise<IndexData[]> {
    const { embedding, knowledgeBases } = this.deps.settings()
    const current = embedding && embeddingKey(embedding)
    const bytes = new Map<string, IndexData>()
    for (const entry of await this.deps.fs.list(CACHE_DIR)) {
      const match = /\/knowledge\/([^/]+)\/([^/]+)\/shard-\d+\.bin$/.exec(entry.path)
      if (!match) continue
      const [, kbId, key] = match as unknown as [string, string, string]
      if (!knowledgeBases.some(({ id }) => id === kbId)) continue
      const data = bytes.get(`${kbId}/${key}`) ?? { kbId, key, current: key === current, bytes: 0 }
      data.bytes += entry.size
      bytes.set(`${kbId}/${key}`, data)
    }
    return [...bytes.values()]
  }

  private selected(kbIds?: string[]): KnowledgeBase[] {
    const all = this.deps.settings().knowledgeBases
    const chosen = kbIds ? all.filter(({ id }) => kbIds.includes(id)) : []
    return chosen.length > 0 ? chosen : all
  }

  async indexedCount(kbIds?: string[]): Promise<number> {
    if (!this.deps.settings().embedding) return 0
    const paths = new Set<string>()
    for (const { id } of this.selected(kbIds)) for (const path of (await this.store(id)).files.keys()) paths.add(path)
    return paths.size
  }

  async similar(path: string, kbIds?: string[]): Promise<SimilarNotesResponse> {
    const settings = this.deps.settings()
    if (!settings.embedding) return { kind: 'no-embedding-model' }
    return findSimilarNotes({
      knowledgeBases: settings.knowledgeBases,
      indexPdf: settings.indexPdf,
      path,
      scopeKbIds: kbIds,
      search: async (kbId, source, limit) => (await this.store(kbId)).similarTo(source, limit),
    })
  }

  /** Search by meaning and by words; by words alone when there is no index or the model does not answer. */
  async search(query: string, options: { base?: string; limit?: number; signal?: AbortSignal } = {}): Promise<SearchOutcome> {
    const settings = this.deps.settings()
    const named = options.base?.trim().toLowerCase()
    const bases = named ? settings.knowledgeBases.filter((base) => base.name.toLowerCase() === named) : settings.knowledgeBases
    if (named && bases.length === 0) {
      const names = settings.knowledgeBases.map(({ name }) => name).join(', ')
      throw new Error(`Unknown knowledge base "${options.base}". Available: ${names}.`)
    }
    const limit = options.limit ?? settings.limit
    await this.deps.metadata.settled()
    const files = this.deps.metadata.allFiles().filter((path) => !named || bases.some((base) => indexable(path, base, settings.indexPdf)))
    const textOf = (path: string) => this.deps.metadata.indexedText(path)
    let semantic = null
    let fallback: string | undefined
    if (!(await this.hasIndex())) fallback = 'No knowledge base is indexed: searched by keywords only.'
    else {
      try {
        const vector = await this.deps.embedder(this.choice()).embed(query, 'query', options.signal)
        const groups = []
        for (const { id } of bases) {
          groups.push((await this.store(id)).search(vector, { limit, minSimilarity: settings.minSimilarity }))
        }
        semantic = mergeChunkHits(groups, limit)
      } catch (error) {
        options.signal?.throwIfAborted()
        fallback = `The embedding model did not answer (${error instanceof Error ? error.message : error}): searched by keywords only.`
      }
    }
    return { fallback, results: hybridResults({ query, semantic, files, textOf, limit }) }
  }
}
