import type { IndexRun, IndexRunMode } from './runs.ts'
import type { LocalModelState } from './local.ts'
import type { SimilarNotesOutcome } from '../domain/similarNotes.ts'
import type { EmbeddingChoice } from './settings.ts'

/** What changes while the app runs, pushed to the client as `knowledge/state`. */
export interface KnowledgeState {
  runs: Record<string, IndexRun>
  activeKbId: string | null
  queuedKbIds: string[]
  localModels: Record<string, LocalModelState>
  /** Counts what is on disk or in scope: the client asks for `stats` again when it changes. */
  indexVersion: number
}

export interface KnowledgeBaseStats {
  files: number
  chunks: number
  /** Of the index on disk. */
  bytes: number
  /** Files that differ from the index; null when there is none to differ from. */
  pending: number | null
}

/** An index on disk, of the model that is current or of another one. */
export interface IndexData {
  kbId: string
  key: string
  current: boolean
  bytes: number
}

export type SimilarNotesResponse = SimilarNotesOutcome | { kind: 'no-embedding-model' }

export interface KnowledgeRemoteApi {
  state(): Promise<KnowledgeState>
  stats(): Promise<Record<string, KnowledgeBaseStats>>
  /** Starts a run of each base named, and does not wait for it. */
  index(kbIds: string[], mode: IndexRunMode): Promise<void>
  /** Index one note now, and answer once it is done. */
  indexFile(kbIds: string[], path: string): Promise<void>
  cancel(kbId?: string): Promise<void>
  similar(path: string, kbIds?: string[]): Promise<SimilarNotesResponse>
  /** How many different files the indexes of these bases hold. */
  indexedCount(kbIds?: string[]): Promise<number>
  /** Embed a word with a model, to see that it answers; gives the dimension of its vectors. */
  testEmbedding(choice: EmbeddingChoice): Promise<number>
  download(modelId: string): Promise<void>
  cancelDownload(modelId: string): Promise<void>
  removeModel(modelId: string): Promise<void>
  indexData(): Promise<IndexData[]>
  removeIndex(kbId: string, key: string): Promise<void>
}
