import { Service, type Context } from '@topos/cordis'
import { Observable } from './store.ts'

declare module '@topos/cordis' {
  interface Context {
    pendingEdits: PendingEditsClient
  }
}

/** What agents changed, on the client (`ctx.pendingEdits`): follows the host's list. */
export class PendingEditsClient extends Service {
  static inject = ['remote']

  /** By path, the text each file had before what is pending. */
  readonly originals = new Observable<ReadonlyMap<string, string>>(new Map())
  private readonly host

  constructor(ctx: Context) {
    super(ctx, 'pendingEdits')
    this.host = ctx.remote.service('pendingEdits')
    ctx.remote.subscribe('pending-edits/changed', (changed) => this.take(changed))
    void this.host.all().then(
      (all) => this.take(all),
      (error: unknown) => ctx.logger('core').warn(error),
    )
  }

  /** `path` is now what `original` and the changes still pending make; null when all are kept or taken back. */
  set(path: string, original: string | null): void {
    if ((this.originals.getSnapshot().get(path) ?? null) === original) return
    this.take({ [path]: original })
    void this.host.set(path, original).catch((error: unknown) => this.ctx.logger('core').warn(error))
  }

  private take(changed: Record<string, string | null>): void {
    const next = new Map(this.originals.getSnapshot())
    for (const [path, original] of Object.entries(changed)) {
      if (original === null) next.delete(path)
      else next.set(path, original)
    }
    this.originals.set(next)
  }
}
