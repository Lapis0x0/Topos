/** Where a chunk is in its file: 1-based lines, and the page for a PDF. */
export interface ChunkMetadata {
  startLine: number
  endLine: number
  page?: number
}

export interface KnowledgeBase {
  id: string
  name: string
  /** Read by the model to pick a base; may be empty. */
  description: string
  /** Vault paths (folders or files). An empty `include` means everything; any `exclude` wins. */
  include: string[]
  exclude: string[]
}

/** One chunk found by a search. */
export interface ChunkHit {
  path: string
  content: string
  metadata: ChunkMetadata
  similarity: number
}

/** The background similarity of a knowledge base: what "unrelated" scores there. */
export interface Baseline {
  mean: number
  std: number
}

export interface SimilarChunkResults {
  rows: ChunkHit[]
  /** `null` for an index too small to sample. */
  baseline: Baseline | null
}
