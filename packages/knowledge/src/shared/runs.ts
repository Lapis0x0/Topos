import type { RagIndexFailureKind } from '../domain/ragIndexErrors.ts'

export type IndexRunStatus = 'idle' | 'running' | 'queued' | 'retry_scheduled' | 'failed' | 'completed'
export type IndexRunMode = 'rebuild' | 'sync'
export type IndexRunTrigger = 'manual' | 'auto'

/** What is known about the last or current index run of a knowledge base. */
export interface IndexRun {
  status: IndexRunStatus
  mode: IndexRunMode | null
  trigger: IndexRunTrigger | null
  retryPolicy: 'none' | 'transient'
  updatedAt: number
  currentFile?: string
  totalFiles?: number
  completedFiles?: number
  totalChunks?: number
  completedChunks?: number
  waitingForRateLimit?: boolean
  retryCount: number
  retryAt?: number
  /** `interrupted`: the app stopped in the middle of the run. */
  failureKind?: RagIndexFailureKind | 'interrupted'
  failureMessage?: string
  failureHttpStatus?: number
  /** Files the model refused on the last completed run: indexed in part, not tried again. */
  permanentFailedPaths?: string[]
}
