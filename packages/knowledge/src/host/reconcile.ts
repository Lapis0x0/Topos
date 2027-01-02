import type { FileSystemApi } from '@topos/core/host'
import { planReconcile, type DesiredChunk } from '../domain/reconciler.ts'
import { classifyRagIndexError, RagIndexIncompleteError, type RagIndexFailureKind } from '../domain/ragIndexErrors.ts'
import { matchesIncludeExcludeScope } from '../domain/scope-match.ts'
import type { KnowledgeBase } from '../domain/types.ts'
import { backoff } from './backoff.ts'
import { chunkMarkdown, chunkPdf } from './chunking.ts'
import type { Embedder } from './embedding.ts'
import { normalize, type IndexStore, type StoredFile } from './store.ts'

// Files are read, compared and embedded a batch at a time, so that only a batch's text is in memory.
const BATCH_FILES = 64
const BATCH_CHUNKS = 256

export interface IndexProgress {
  totalFiles: number
  completedFiles: number
  totalChunks: number
  completedChunks: number
  currentFile?: string
  waitingForRateLimit?: boolean
}

export interface ReconcileResult {
  /** Files some chunks of which the model refused: indexed without them, and not tried again. */
  permanentFailedPaths: string[]
  /** Files that could not be read: left as they were, and tried again next time. */
  chunkifyFailedPaths: string[]
  /** How many contents were sent to the model. */
  embedded: number
}

export interface IndexConfig {
  chunkSize: number
  indexPdf: boolean
}

export interface ReconcileOptions extends IndexConfig {
  fs: FileSystemApi
  /** Every file of the vault, hidden ones left out. */
  allFiles: readonly string[]
  base: KnowledgeBase
  /** Only these paths; absent: the whole vault. */
  paths?: readonly string[]
  concurrency: number
  signal?: AbortSignal
  onProgress?(progress: IndexProgress): void
  /** A file could not be read or taken apart. */
  onUnreadable?(path: string, error: unknown): void
  /** The first wait before a failed request is tried again. */
  retryDelayMs?: number
}

export function indexable(path: string, base: KnowledgeBase, indexPdf: boolean): boolean {
  const extension = path.slice(path.lastIndexOf('.') + 1).toLowerCase()
  if (extension !== 'md' && !(extension === 'pdf' && indexPdf)) return false
  return matchesIncludeExcludeScope(path, base.include, base.exclude)
}

/** Which files an index has to read again and which it has to forget, by their size and time. */
export async function diffFiles(
  store: IndexStore,
  { fs, allFiles, base, indexPdf, paths }: Pick<ReconcileOptions, 'fs' | 'allFiles' | 'base' | 'indexPdf' | 'paths'>,
) {
  const stats = new Map((await fs.list()).map((entry) => [entry.path, entry]))
  const scope = paths && new Set(paths)
  const inScope = (path: string) => !scope || scope.has(path)
  const candidates = allFiles.filter((path) => inScope(path) && indexable(path, base, indexPdf) && (stats.get(path)?.size ?? 0) > 0)
  const wanted = new Set(candidates)
  return {
    total: candidates.length,
    changed: candidates.flatMap((path) => {
      const { mtime, size } = stats.get(path)!
      const stored = store.files.get(path)
      return stored && stored.mtime === mtime && stored.size === size ? [] : [{ path, mtime, size }]
    }),
    removed: [...store.files.keys()].filter((path) => inScope(path) && !wanted.has(path)),
  }
}

interface Failure {
  error: unknown
  kind: RagIndexFailureKind
}

/**
 * Make the index equal to the files. A file is written once all its chunks have
 * vectors, so an interrupted or failed run leaves it as it was, to be done again.
 */
export async function reconcile(store: IndexStore, embedder: Embedder, options: ReconcileOptions): Promise<ReconcileResult> {
  const { fs, signal, onProgress, chunkSize } = options
  const { changed, removed } = await diffFiles(store, options)
  // before anything is removed: a renamed file's vectors are the removed one's
  const known = store.vectorsByHash()
  for (const path of removed) store.delete(path)
  await store.flush()

  const result: ReconcileResult = { permanentFailedPaths: [], chunkifyFailedPaths: [], embedded: 0 }
  const incomplete: string[] = []
  const progress: IndexProgress = { totalFiles: changed.length, completedFiles: 0, totalChunks: 0, completedChunks: 0 }
  const report = (patch: Partial<IndexProgress> = {}) => {
    Object.assign(progress, patch)
    onProgress?.({ ...progress })
  }
  report()

  for (let next = 0; next < changed.length;) {
    const batch: { path: string; mtime: number; size: number; chunks: DesiredChunk[] }[] = []
    let chunkCount = 0
    while (next < changed.length && batch.length < BATCH_FILES && chunkCount < BATCH_CHUNKS) {
      signal?.throwIfAborted()
      const file = changed[next++]!
      report({ currentFile: file.path })
      try {
        const data = await fs.read(file.path)
        const chunks = file.path.toLowerCase().endsWith('.pdf')
          ? await chunkPdf(data, chunkSize, signal)
          : chunkMarkdown(new TextDecoder().decode(data), chunkSize)
        batch.push({ ...file, chunks })
        chunkCount += chunks.length
      } catch (error) {
        signal?.throwIfAborted()
        options.onUnreadable?.(file.path, error)
        result.chunkifyFailedPaths.push(file.path)
        progress.completedFiles++
      }
    }

    const { toEmbed, reusedCount } = planReconcile(
      batch.flatMap((file) => file.chunks),
      known,
    )
    report({ totalChunks: progress.totalChunks + toEmbed.length + reusedCount, completedChunks: progress.completedChunks + reusedCount })
    const failures = new Map<string, Failure>()
    let succeeded = 0
    let cursor = 0
    const worker = async () => {
      while (cursor < toEmbed.length) {
        const chunk = toEmbed[cursor++]!
        try {
          const vector = await backoff(() => embedder.embed(chunk.content, 'document', signal), {
            delayMs: options.retryDelayMs,
            signal,
            retry: (error) => {
              if (classifyRagIndexError(error) !== 'transient') return false
              if ((error as { status?: number }).status === 429) report({ waitingForRateLimit: true })
              return true
            },
          })
          known.set(chunk.contentHash, normalize(vector))
          succeeded++
          result.embedded++
          report({ completedChunks: progress.completedChunks + 1, waitingForRateLimit: false })
        } catch (error) {
          signal?.throwIfAborted()
          failures.set(chunk.contentHash, { error, kind: classifyRagIndexError(error) })
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(options.concurrency, toEmbed.length) }, worker))
    signal?.throwIfAborted()

    for (const file of batch) {
      const failed = file.chunks.flatMap((chunk) => failures.get(chunk.contentHash) ?? [])
      if (failed.some((failure) => failure.kind === 'transient')) {
        incomplete.push(file.path)
        continue
      }
      // nothing got through: the cause is the model's setup, not this file
      if (failed.length > 0 && succeeded === 0) continue
      if (failed.length > 0) result.permanentFailedPaths.push(file.path)
      const stored: StoredFile = {
        mtime: file.mtime,
        size: file.size,
        chunks: file.chunks.flatMap((chunk) => {
          const vector = known.get(chunk.contentHash)
          if (!vector) return []
          const { startLine, endLine, page } = chunk
          const metadata = page === undefined ? { startLine, endLine } : { startLine, endLine, page }
          return [{ hash: chunk.contentHash, content: chunk.content, metadata, vector }]
        }),
      }
      store.set(file.path, stored)
    }
    await store.flush()
    report({ completedFiles: progress.completedFiles + batch.length })

    // a whole batch failed: stop rather than ask for every other file in vain
    if (failures.size > 0 && succeeded === 0) {
      if (incomplete.length > 0) break
      const { error } = [...failures.values()].pop()!
      throw error instanceof Error ? error : new Error(String(error))
    }
  }

  if (incomplete.length > 0) throw new RagIndexIncompleteError(incomplete)
  return result
}
