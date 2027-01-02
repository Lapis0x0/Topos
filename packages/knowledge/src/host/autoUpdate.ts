import { classifyRagIndexError } from '../domain/ragIndexErrors.ts'
import { getNextAutomaticRetry, MAX_AUTOMATIC_RETRIES, type AutomaticRetrySchedule } from '../domain/limitedAutomaticRetry.ts'
import { matchesIncludeExcludeScope } from '../domain/scope-match.ts'
import { isEmbeddingReady, type KnowledgeSettingsValues } from '../shared/settings.ts'

const EDIT_IDLE_WINDOW_MS = 5 * 60_000
const SUCCESS_COOLDOWN_MS = 2 * 60_000
const RETRY_SCHEDULE: AutomaticRetrySchedule = [5 * 60_000, 15 * 60_000, 30 * 60_000]

export interface AutoUpdateDeps {
  settings(): KnowledgeSettingsValues
  /** Whether the chosen model can be used now: a local one has to be downloaded. */
  ready(): boolean
  /** `paths` absent: the whole vault. */
  runIndex(kbId: string, paths: string[] | undefined): Promise<unknown>
  retryCount(kbId: string): number
  markRetryScheduled(kbId: string, input: { retryAt: number; retryCount: number; failureMessage?: string }): void
  clearRetryScheduled(kbId: string): void
}

/** Waits until one base's edits pause, then asks for a sync; tries again after 5, 15 and 30 minutes. */
class Worker {
  private timer: ReturnType<typeof setTimeout> | null = null
  private running = false
  private readonly dirty = new Set<string>()
  private fullScan = false
  private changedDuringRun = false
  private lastRunFinishedAt: number | null = null

  constructor(
    private readonly kbId: string,
    private readonly deps: AutoUpdateDeps,
  ) {}

  dispose(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    this.dirty.clear()
    this.fullScan = false
  }

  restore(retryAt: number): void {
    if (!this.enabled()) return
    this.fullScan = true
    this.schedule(Math.max(0, retryAt - Date.now()))
  }

  changed(path: string, fullScan: boolean): void {
    if (!this.enabled() || this.deps.retryCount(this.kbId) >= MAX_AUTOMATIC_RETRIES) return
    if (fullScan) this.fullScan = true
    else if (this.selects(path)) this.dirty.add(path)
    else return
    if (this.running) this.changedDuringRun = true
    else this.schedule(EDIT_IDLE_WINDOW_MS)
  }

  private enabled(): boolean {
    const settings = this.deps.settings()
    return (
      settings.enabled &&
      settings.autoUpdate &&
      isEmbeddingReady(settings) &&
      this.deps.ready() &&
      settings.knowledgeBases.some(({ id }) => id === this.kbId)
    )
  }

  private selects(path: string): boolean {
    const settings = this.deps.settings()
    const extension = path.slice(path.lastIndexOf('.') + 1).toLowerCase()
    if (extension !== 'md' && !(extension === 'pdf' && settings.indexPdf)) return false
    const base = settings.knowledgeBases.find(({ id }) => id === this.kbId)
    return !!base && matchesIncludeExcludeScope(path, base.include, base.exclude)
  }

  private schedule(delayMs: number): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = setTimeout(() => {
      this.timer = null
      void this.update()
    }, delayMs)
  }

  private async update(): Promise<void> {
    if (this.running || (this.dirty.size === 0 && !this.fullScan)) return
    const since = this.lastRunFinishedAt === null ? Infinity : Date.now() - this.lastRunFinishedAt
    if (since < SUCCESS_COOLDOWN_MS) return this.schedule(SUCCESS_COOLDOWN_MS - since)
    if (!this.enabled()) return
    this.running = true
    this.changedDuringRun = false
    const paths = [...this.dirty]
    const fullScan = this.fullScan
    this.dirty.clear()
    this.fullScan = false
    let retrying = false
    let aborted = false
    try {
      this.deps.clearRetryScheduled(this.kbId)
      await this.deps.runIndex(this.kbId, fullScan ? undefined : paths)
    } catch (error) {
      for (const path of paths) this.dirty.add(path)
      this.fullScan ||= fullScan
      const kind = classifyRagIndexError(error)
      aborted = kind === 'aborted'
      const next = kind === 'transient' && this.enabled() ? getNextAutomaticRetry(this.deps.retryCount(this.kbId), RETRY_SCHEDULE) : null
      if (next) {
        retrying = true
        this.deps.markRetryScheduled(this.kbId, {
          retryAt: Date.now() + next.delayMs,
          retryCount: next.retryCount,
          failureMessage: error instanceof Error ? error.message : String(error),
        })
        this.schedule(next.delayMs)
      }
    } finally {
      this.running = false
      this.lastRunFinishedAt = Date.now()
      if (!retrying && (aborted || this.changedDuringRun)) this.schedule(EDIT_IDLE_WINDOW_MS)
    }
  }
}

/** One worker per knowledge base: each waits and retries on its own. */
export class AutoUpdater {
  private readonly workers = new Map<string, Worker>()

  constructor(private readonly deps: AutoUpdateDeps) {}

  /** A file changed; `fullScan` when a folder moved or went and the paths cannot be told. */
  changed(path: string, fullScan = false): void {
    this.sync()
    for (const worker of this.workers.values()) worker.changed(path, fullScan)
  }

  /** Take up a retry that was waiting when the app stopped. */
  restore(kbId: string, retryAt: number): void {
    this.sync()
    this.workers.get(kbId)?.restore(retryAt)
  }

  dispose(): void {
    for (const worker of this.workers.values()) worker.dispose()
    this.workers.clear()
  }

  private sync(): void {
    const ids = new Set(this.deps.settings().knowledgeBases.map(({ id }) => id))
    for (const [id, worker] of this.workers) {
      if (ids.has(id)) continue
      worker.dispose()
      this.workers.delete(id)
    }
    for (const id of ids) if (!this.workers.has(id)) this.workers.set(id, new Worker(id, this.deps))
  }
}
