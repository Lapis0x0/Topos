import { createHash } from 'node:crypto'
import type { FileSystemApi } from '@topos/core/host'
import type { Baseline, ChunkHit, ChunkMetadata, SimilarChunkResults } from '../domain/types.ts'

/**
 * The vectors of one knowledge base made by one model, in `.topos/cache`: a
 * cache that the notes can rebuild. A file's chunks are in one of `SHARDS`
 * files by the hash of its path, so that a change rewrites a small part of
 * the index, and each write replaces a whole file: an interrupted run leaves
 * every file either as it was or as it is now.
 *
 * A shard is `[u32 header length][JSON header][float32 vectors]`, the vectors
 * in the order the header lists the chunks.
 */

const SHARDS = 64
const VERSION = 1
/** Random chunk pairs the background similarity is estimated from. */
const BASELINE_SAMPLES = 4000
/** The estimate is redone once the index has changed in size by this fraction. */
const BASELINE_STALE_RATIO = 0.25

export interface StoredChunk {
  hash: string
  content: string
  metadata: ChunkMetadata
  /** L2-normalized. */
  vector: Float32Array
}

export interface StoredFile {
  mtime: number
  size: number
  chunks: StoredChunk[]
}

interface ShardHeader {
  version: number
  dimension: number
  files: { path: string; mtime: number; size: number; chunks: { hash: string; content: string; metadata: ChunkMetadata }[] }[]
}

export interface SearchScope {
  /** Vault paths. Both empty or absent: everything. */
  files?: readonly string[]
  folders?: readonly string[]
  exclude?: readonly string[]
}

const shardOf = (path: string) => createHash('sha1').update(path).digest()[0]! % SHARDS

const under = (path: string, rule: string) => path === rule || path.startsWith(`${rule}/`)

export function normalize(vector: ArrayLike<number>): Float32Array {
  const out = Float32Array.from(vector)
  let sum = 0
  for (const value of out) sum += value * value
  const norm = Math.sqrt(sum)
  if (norm > 0) for (let i = 0; i < out.length; i++) out[i]! /= norm
  return out
}

const dot = (a: Float32Array, b: Float32Array) => {
  let sum = 0
  for (let i = 0; i < a.length; i++) sum += a[i]! * b[i]!
  return sum
}

export class IndexStore {
  readonly files = new Map<string, StoredFile>()
  private dirty = new Set<number>()
  private shardBytes = new Map<number, number>()
  private baselineCache: { value: Baseline | null; count: number } | null = null

  private constructor(
    private readonly fs: FileSystemApi,
    readonly dir: string,
  ) {}

  /** What is on disk; a shard that cannot be read counts as not indexed. */
  static async open(fs: FileSystemApi, dir: string): Promise<IndexStore> {
    const store = new IndexStore(fs, dir)
    for (const entry of await fs.list(dir)) {
      const match = /\/shard-(\d+)\.bin$/.exec(entry.path)
      if (!match) continue
      try {
        store.readShard(await fs.read(entry.path))
        store.shardBytes.set(Number(match[1]), entry.size)
      } catch {
        // rebuilt by the next run
      }
    }
    return store
  }

  get chunkCount(): number {
    let count = 0
    for (const file of this.files.values()) count += file.chunks.length
    return count
  }

  get bytes(): number {
    return [...this.shardBytes.values()].reduce((a, b) => a + b, 0)
  }

  set(path: string, file: StoredFile): void {
    this.files.set(path, file)
    this.dirty.add(shardOf(path))
  }

  delete(path: string): void {
    if (this.files.delete(path)) this.dirty.add(shardOf(path))
  }

  /** Write the shards that changed. */
  async flush(): Promise<void> {
    if (this.dirty.size === 0) return
    const shards = [...this.dirty]
    this.dirty = new Set()
    const members = new Map<number, [string, StoredFile][]>(shards.map((shard) => [shard, []]))
    for (const entry of this.files) members.get(shardOf(entry[0]))?.push(entry)
    for (const [shard, files] of members) {
      const path = `${this.dir}/shard-${shard}.bin`
      if (files.length === 0) {
        await this.fs.remove(path).catch(() => {})
        this.shardBytes.delete(shard)
        continue
      }
      const data = writeShard(files)
      await this.fs.write(path, data)
      this.shardBytes.set(shard, data.byteLength)
    }
  }

  async clear(): Promise<void> {
    this.files.clear()
    this.dirty.clear()
    this.shardBytes.clear()
    this.baselineCache = null
    await this.fs.remove(this.dir).catch(() => {})
  }

  private readShard(data: Uint8Array): void {
    const length = new DataView(data.buffer, data.byteOffset).getUint32(0, true)
    const header = JSON.parse(new TextDecoder().decode(data.subarray(4, 4 + length))) as ShardHeader
    if (header.version !== VERSION) return
    // a copy: the floats must start at a multiple of four, and the file's buffer can go
    const floats = new Float32Array(data.slice(4 + length).buffer)
    let at = 0
    for (const { path, mtime, size, chunks } of header.files) {
      this.files.set(path, {
        mtime,
        size,
        chunks: chunks.map((chunk) => ({ ...chunk, vector: floats.subarray(at, (at += header.dimension)) })),
      })
    }
    if (at !== floats.length) throw new Error('a truncated shard')
  }

  /** The stored vector of each content, for reuse. */
  vectorsByHash(): Map<string, Float32Array> {
    const known = new Map<string, Float32Array>()
    for (const file of this.files.values()) for (const chunk of file.chunks) known.set(chunk.hash, chunk.vector)
    return known
  }

  /** The chunks most similar to `query` (any length; it is normalized), best first. */
  search(query: ArrayLike<number>, options: { limit: number; minSimilarity?: number; scope?: SearchScope }): ChunkHit[] {
    const target = normalize(query)
    const { files = [], folders = [], exclude = [] } = options.scope ?? {}
    const restricted = files.length + folders.length > 0
    const hits: { path: string; chunk: StoredChunk; similarity: number }[] = []
    for (const [path, file] of this.files) {
      if (exclude.some((rule) => under(path, rule))) continue
      if (restricted && !files.includes(path) && !folders.some((folder) => under(path, folder))) continue
      for (const chunk of file.chunks) {
        if (chunk.vector.length !== target.length) continue
        const similarity = dot(chunk.vector, target)
        if (similarity > (options.minSimilarity ?? -Infinity)) hits.push({ path, chunk, similarity })
      }
    }
    return hits
      .sort((a, b) => b.similarity - a.similarity)
      .slice(0, options.limit)
      .map(({ path, chunk, similarity }) => ({ path, content: chunk.content, metadata: chunk.metadata, similarity }))
  }

  /** The chunks nearest to the mean of a file's own, that file left out; `null` when it holds none of it. */
  similarTo(path: string, limit: number): SimilarChunkResults | null {
    const chunks = this.files.get(path)?.chunks ?? []
    if (chunks.length === 0) return null
    const mean = new Float32Array(chunks[0]!.vector.length)
    for (const { vector } of chunks) for (let i = 0; i < mean.length; i++) mean[i]! += vector[i]! / chunks.length
    const rows = this.search(mean, { limit, minSimilarity: 0, scope: { exclude: [path] } })
    return { rows, baseline: this.baseline() }
  }

  /** How similar two chunks of this base are on the whole. */
  baseline(): Baseline | null {
    const count = this.chunkCount
    const cached = this.baselineCache
    if (cached && Math.abs(count - cached.count) <= cached.count * BASELINE_STALE_RATIO) return cached.value
    const vectors: Float32Array[] = []
    for (const file of this.files.values()) for (const chunk of file.chunks) vectors.push(chunk.vector)
    let value: Baseline | null = null
    if (vectors.length >= 2) {
      let sum = 0
      let squares = 0
      for (let i = 0; i < BASELINE_SAMPLES; i++) {
        const first = Math.floor(Math.random() * vectors.length)
        // another chunk than the first
        const second = (first + 1 + Math.floor(Math.random() * (vectors.length - 1))) % vectors.length
        const similarity = dot(vectors[first]!, vectors[second]!)
        sum += similarity
        squares += similarity * similarity
      }
      const mean = sum / BASELINE_SAMPLES
      value = { mean, std: Math.sqrt(Math.max(0, squares / BASELINE_SAMPLES - mean * mean)) }
    }
    this.baselineCache = { value, count }
    return value
  }
}

function writeShard(files: [string, StoredFile][]): Uint8Array {
  const dimension = files.find(([, file]) => file.chunks.length > 0)?.[1].chunks[0]!.vector.length ?? 0
  const header: ShardHeader = {
    version: VERSION,
    dimension,
    files: files.map(([path, { mtime, size, chunks }]) => ({
      path,
      mtime,
      size,
      chunks: chunks.map(({ hash, content, metadata }) => ({ hash, content, metadata })),
    })),
  }
  const json = new TextEncoder().encode(JSON.stringify(header))
  const total = files.reduce((sum, [, file]) => sum + file.chunks.length, 0)
  const data = new Uint8Array(4 + json.byteLength + total * dimension * 4)
  new DataView(data.buffer).setUint32(0, json.byteLength, true)
  data.set(json, 4)
  let at = 4 + json.byteLength
  for (const [, file] of files) {
    for (const { vector } of file.chunks) {
      data.set(new Uint8Array(vector.buffer, vector.byteOffset, vector.byteLength), at)
      at += vector.byteLength
    }
  }
  return data
}
