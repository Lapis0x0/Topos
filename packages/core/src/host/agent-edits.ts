import { Service, type Context } from '@topos/cordis'
import { isToposError, isWithin, type PendingEditsApi } from '../shared/index.ts'

declare module '@topos/cordis' {
  interface Context {
    agentEdits: AgentEdits
  }
  interface Events {
    /** The files whose pending changes are others now: their text before, null when none are pending. */
    'pending-edits/changed'(changed: Record<string, string | null>): void
  }
}

const CACHE = '.topos/cache/pending-edits.json'

/** The host's list of what agents changed (`ctx.agentEdits`), kept over restarts. */
export class AgentEdits extends Service implements PendingEditsApi {
  static inject = ['fs']

  private originals = new Map<string, string>()
  private loading: Promise<void>
  private saving = Promise.resolve()

  constructor(ctx: Context) {
    super(ctx, 'agentEdits')
    this.loading = this.load()
    ctx.on('fs/changed', (changes) => {
      for (const { kind, path, oldPath } of changes) {
        const from = kind === 'rename' ? oldPath : kind === 'delete' ? path : undefined
        if (from === undefined) continue
        for (const [known, original] of [...this.originals]) {
          if (!isWithin(known, from)) continue
          const to = kind === 'rename' ? path + known.slice(from.length) : null
          this.put({ [known]: null, ...(to !== null && { [to]: original }) })
        }
      }
    })
  }

  all(): Record<string, string> {
    return Object.fromEntries(this.originals)
  }

  /** An agent changed a file that was there. What it changed before and is still pending is pending with this. */
  async record(path: string, before: string, after: string): Promise<void> {
    await this.loading
    const original = this.originals.get(path) ?? before
    this.put({ [path]: original === after ? null : original })
  }

  async set(path: string, original: string | null): Promise<void> {
    await this.loading
    this.put({ [path]: original })
  }

  private put(changes: Record<string, string | null>): void {
    const changed = Object.entries(changes).filter(([path, original]) => (this.originals.get(path) ?? null) !== original)
    if (changed.length === 0) return
    for (const [path, original] of changed) {
      if (original === null) this.originals.delete(path)
      else this.originals.set(path, original)
    }
    this.ctx.emit('pending-edits/changed', Object.fromEntries(changed))
    this.saving = this.saving.then(() =>
      this.ctx.fs
        .write(CACHE, new TextEncoder().encode(JSON.stringify(this.all())))
        .catch((error: unknown) => this.ctx.logger('core').warn('could not keep the pending edits: %s', error)),
    )
  }

  private async load(): Promise<void> {
    try {
      const kept = JSON.parse(new TextDecoder().decode(await this.ctx.fs.read(CACHE))) as Record<string, string>
      for (const [path, original] of Object.entries(kept)) {
        if ((await this.ctx.fs.stat(path)) !== null) this.originals.set(path, original)
      }
      if (this.originals.size > 0) this.ctx.emit('pending-edits/changed', this.all())
    } catch (error) {
      if (!isToposError(error, 'NOT_FOUND')) this.ctx.logger('core').warn('could not read the pending edits: %s', error)
    }
  }
}
