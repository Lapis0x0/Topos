import type { IndexRun, IndexRunMode, IndexRunTrigger } from '../shared/runs.ts'
import { describeRagIndexError } from '../domain/ragIndexErrors.ts'
import { getNextAutomaticRetry, type AutomaticRetrySchedule } from '../domain/limitedAutomaticRetry.ts'
import type { IndexProgress, ReconcileResult } from './reconcile.ts'

export interface RunOptions {
  /** `rebuild` empties the index first; `sync` only does what differs. */
  mode: IndexRunMode
  /** Only these paths; absent: the whole vault. */
  paths?: string[]
  trigger: IndexRunTrigger
  /** Whether a transient failure is tried again by itself. */
  retryPolicy: 'none' | 'transient'
}

export interface IndexServiceDeps {
  execute(
    kbId: string,
    options: RunOptions & { signal: AbortSignal; onProgress: (progress: IndexProgress) => void },
  ): Promise<ReconcileResult>
  knowledgeBaseIds(): string[]
  /** Where the runs are kept over restarts. */
  load(): Promise<Record<string, Partial<IndexRun>> | null>
  save(runs: Record<string, IndexRun>): Promise<void>
  onChange(): void
}

const INTERRUPTED_RETRY_DELAY_MS = 15_000
const MANUAL_RETRY_SCHEDULE: AutomaticRetrySchedule = [5 * 60_000, 15 * 60_000, 30 * 60_000]

const idleRun = (): IndexRun => ({ status: 'idle', mode: null, trigger: null, retryPolicy: 'none', updatedAt: 0, retryCount: 0 })

interface Queued {
  options: RunOptions
  waiters: Waiter[]
  automatic: boolean
}

interface Waiter {
  resolve(result: ReconcileResult): void
  reject(error: unknown): void
}

/** A rebuild covers a queued sync; paths add up unless either side is the whole vault. */
const merge = (a: RunOptions, b: RunOptions): RunOptions => ({
  mode: a.mode === 'rebuild' || b.mode === 'rebuild' ? 'rebuild' : 'sync',
  paths: a.paths && b.paths ? [...new Set([...a.paths, ...b.paths])] : undefined,
  trigger: a.trigger === 'manual' || b.trigger === 'manual' ? 'manual' : 'auto',
  retryPolicy: a.retryPolicy === 'transient' || b.retryPolicy === 'transient' ? 'transient' : 'none',
})

/**
 * Runs index passes one knowledge base at a time. A request for a base that is
 * running or waiting is folded into its next pass.
 */
export class IndexService {
  readonly runs = new Map<string, IndexRun>()
  activeKbId: string | null = null
  private abort: AbortController | null = null
  private readonly queue = new Map<string, Queued>()
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>()
  private idleWaiters: (() => void)[] = []
  private disposed = false
  private saving: Promise<void> = Promise.resolve()

  constructor(private readonly deps: IndexServiceDeps) {}

  get queuedKbIds(): string[] {
    return [...this.queue.keys()]
  }

  run(kbId: string): IndexRun {
    return this.runs.get(kbId) ?? idleRun()
  }

  /** Take up what was running or waiting to be tried again when the app last stopped. */
  async initialize(): Promise<void> {
    const stored = await this.deps.load()
    const known = new Set(this.deps.knowledgeBaseIds())
    for (const [kbId, partial] of Object.entries(stored ?? {})) {
      if (!known.has(kbId)) continue
      let run: IndexRun = { ...idleRun(), ...partial }
      if (run.status === 'running' || run.status === 'queued') {
        const recover = run.retryPolicy === 'transient' && run.mode !== null
        run = {
          ...run,
          status: recover ? 'retry_scheduled' : 'failed',
          // resumed as a sync, which keeps what was done
          mode: recover ? 'sync' : run.mode,
          retryAt: recover ? Date.now() + INTERRUPTED_RETRY_DELAY_MS : undefined,
          failureKind: 'interrupted',
          updatedAt: Date.now(),
        }
      }
      this.runs.set(kbId, run)
      if (run.status === 'retry_scheduled' && run.trigger === 'manual') {
        this.arm(
          kbId,
          { mode: run.mode ?? 'sync', trigger: 'manual', retryPolicy: 'transient' },
          Math.max(0, (run.retryAt ?? 0) - Date.now()),
        )
      }
    }
    this.changed()
  }

  /** Resolves when the pass that covers this request is done. */
  request(kbId: string, options: RunOptions, automatic = false): Promise<ReconcileResult> {
    this.disarm(kbId)
    return new Promise((resolve, reject) => {
      const waiter = { resolve, reject }
      const queued = this.queue.get(kbId)
      if (queued) {
        queued.options = merge(queued.options, options)
        queued.waiters.push(waiter)
        queued.automatic &&= automatic
      } else this.queue.set(kbId, { options, waiters: [waiter], automatic })
      if (this.activeKbId !== kbId) this.patch(kbId, { status: 'queued' })
      void this.next()
    })
  }

  /** Stop the run of one base, or of all, and drop what waits. */
  cancel(kbId?: string): void {
    for (const [id, queued] of [...this.queue]) {
      if (kbId !== undefined && id !== kbId) continue
      this.queue.delete(id)
      for (const waiter of queued.waiters) waiter.reject(new DOMException('cancelled', 'AbortError'))
      if (this.activeKbId !== id) this.patch(id, { status: 'idle' })
    }
    for (const id of [...this.timers.keys()]) if (kbId === undefined || id === kbId) this.disarm(id)
    if (kbId === undefined || this.activeKbId === kbId) this.abort?.abort()
    this.changed()
  }

  /** Resolves once nothing of this base runs or waits. */
  async idle(kbId?: string): Promise<void> {
    while (kbId === undefined ? this.activeKbId !== null || this.queue.size > 0 : this.activeKbId === kbId || this.queue.has(kbId)) {
      await new Promise<void>((done) => this.idleWaiters.push(done))
    }
  }

  async forget(kbId: string): Promise<void> {
    this.cancel(kbId)
    await this.idle(kbId)
    this.runs.delete(kbId)
    await this.persist()
    this.deps.onChange()
  }

  /** Note that an auto update is waiting to try again; its timer is the auto updater's. */
  markRetryScheduled(kbId: string, patch: { retryAt: number; retryCount: number; failureMessage?: string }): void {
    this.patch(kbId, { ...patch, status: 'retry_scheduled', trigger: 'auto', retryPolicy: 'transient', failureKind: 'transient' })
  }

  clearRetryScheduled(kbId: string): void {
    if (this.run(kbId).status !== 'retry_scheduled') return
    this.disarm(kbId)
    this.patch(kbId, { status: 'idle', retryAt: undefined, failureKind: undefined, failureMessage: undefined })
  }

  async dispose(): Promise<void> {
    this.disposed = true
    for (const id of [...this.timers.keys()]) this.disarm(id)
    // the run stays recorded as running, so that the next start resumes it
    this.abort?.abort()
    await this.idle(this.activeKbId ?? undefined).catch(() => {})
    await this.saving
  }

  private async next(): Promise<void> {
    if (this.activeKbId !== null || this.disposed) return
    const first = this.queue.entries().next().value
    if (!first) return
    const [kbId, { options, waiters, automatic }] = first
    this.queue.delete(kbId)
    this.activeKbId = kbId
    const abort = (this.abort = new AbortController())
    const previous = this.run(kbId)
    this.patch(kbId, {
      ...idleRun(),
      permanentFailedPaths: previous.permanentFailedPaths,
      status: 'running',
      mode: options.mode,
      trigger: options.trigger,
      retryPolicy: options.retryPolicy,
      retryCount: automatic ? previous.retryCount : 0,
    })
    try {
      const result = await this.deps.execute(kbId, {
        ...options,
        signal: abort.signal,
        onProgress: (progress) => this.patch(kbId, progress, false),
      })
      this.patch(kbId, {
        status: 'completed',
        retryCount: 0,
        currentFile: undefined,
        waitingForRateLimit: false,
        permanentFailedPaths: result.permanentFailedPaths.length > 0 ? result.permanentFailedPaths : undefined,
      })
      for (const waiter of waiters) waiter.resolve(result)
    } catch (error) {
      for (const waiter of waiters) waiter.reject(error)
      if (this.disposed) return
      const failure = describeRagIndexError(error)
      const kind = abort.signal.aborted ? 'aborted' : failure.kind
      const retry =
        kind === 'transient' && options.retryPolicy === 'transient'
          ? getNextAutomaticRetry(this.run(kbId).retryCount, MANUAL_RETRY_SCHEDULE)
          : null
      this.patch(kbId, {
        status: kind === 'aborted' ? 'idle' : retry ? 'retry_scheduled' : 'failed',
        failureKind: kind,
        failureMessage: failure.message,
        failureHttpStatus: failure.httpStatus,
        currentFile: undefined,
        waitingForRateLimit: false,
        retryCount: retry?.retryCount ?? this.run(kbId).retryCount,
        retryAt: retry ? Date.now() + retry.delayMs : undefined,
      })
      // an auto update's retries are the auto updater's
      if (retry && options.trigger === 'manual') this.arm(kbId, options, retry.delayMs)
    } finally {
      this.activeKbId = null
      this.abort = null
      for (const done of this.idleWaiters.splice(0)) done()
      if (!this.disposed) {
        this.deps.onChange()
        void this.next()
      }
    }
  }

  private arm(kbId: string, options: RunOptions, delayMs: number): void {
    this.disarm(kbId)
    this.timers.set(
      kbId,
      setTimeout(() => {
        this.timers.delete(kbId)
        this.request(kbId, options, true).catch(() => {})
      }, delayMs),
    )
  }

  private disarm(kbId: string): void {
    clearTimeout(this.timers.get(kbId))
    this.timers.delete(kbId)
  }

  private patch(kbId: string, patch: Partial<IndexRun>, save = true): void {
    this.runs.set(kbId, { ...this.run(kbId), ...patch, updatedAt: Date.now() })
    // progress comes per chunk: it is shown, not written
    if (save) void this.persist()
    this.deps.onChange()
  }

  private changed(): void {
    void this.persist()
    this.deps.onChange()
  }

  private persist(): Promise<void> {
    return (this.saving = this.saving.then(() => this.deps.save(Object.fromEntries(this.runs))).catch(() => {}))
  }
}
