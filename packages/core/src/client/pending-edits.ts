import { Service, type Context } from '@topos/cordis'
import { Observable } from './store.ts'

declare module '@topos/cordis' {
  interface Context {
    pendingEdits: PendingEditsClient
  }
}

const TELL_AFTER_MS = 300

/**
 * What agents changed, on the client (`ctx.pendingEdits`): follows the host's
 * list. While the person writes, a file's text changes with every key; the
 * host is told after a pause, and until it has answered, what it says of that
 * file is older than what is here.
 */
export class PendingEditsClient extends Service {
  static inject = ['remote']

  /** By path, the text each file had before what is pending. */
  readonly originals = new Observable<ReadonlyMap<string, string>>(new Map())
  private readonly host
  /** Files the host is not up to date on: waiting to be told, or being told. */
  private readonly untold = new Map<string, ReturnType<typeof setTimeout> | null>()

  constructor(ctx: Context) {
    super(ctx, 'pendingEdits')
    this.host = ctx.remote.service('pendingEdits')
    const hear = (changed: Record<string, string | null>) =>
      this.take(Object.fromEntries(Object.entries(changed).filter(([path]) => !this.untold.has(path))))
    ctx.remote.subscribe('pending-edits/changed', hear)
    void this.host.all().then(hear, (error: unknown) => ctx.logger('core').warn(error))
    ctx.on('client/saving', async () => {
      await Promise.all([...this.untold].map(([path, timer]) => timer !== null && this.tell(path)))
    })
  }

  /** `path` is now what `original` and the changes still pending make; null when all are kept or taken back. */
  set(path: string, original: string | null): void {
    if ((this.originals.getSnapshot().get(path) ?? null) === original) return
    this.take({ [path]: original })
    clearTimeout(this.untold.get(path) ?? undefined)
    this.untold.set(
      path,
      setTimeout(() => void this.tell(path), TELL_AFTER_MS),
    )
  }

  private async tell(path: string): Promise<void> {
    clearTimeout(this.untold.get(path) ?? undefined)
    this.untold.set(path, null)
    try {
      await this.host.set(path, this.originals.getSnapshot().get(path) ?? null)
    } catch (error) {
      this.ctx.logger('core').warn(error)
    }
    // changed again meanwhile: the timer set then tells it
    if (this.untold.get(path) === null) this.untold.delete(path)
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
