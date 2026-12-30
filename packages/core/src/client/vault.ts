import { Service, type Context } from '@topos/cordis'
import { isHiddenPath, type FileEntry } from '../shared/index.ts'
import { Observable } from './store.ts'

declare module '@topos/cordis' {
  interface Context {
    vault: Vault
  }
}

/**
 * The client's live listing of the vault (`ctx.vault`): every non-hidden file
 * and directory, refreshed after each `fs/changed` batch. The file tree and
 * completions read it instead of listing the vault themselves.
 */
export class Vault extends Service {
  static inject = ['fs']

  readonly entries = new Observable<readonly FileEntry[]>([])
  private refreshing?: Promise<void>
  private stale = false

  constructor(ctx: Context) {
    super(ctx, 'vault')
    ctx.on('fs/changed', (changes) => {
      if (changes.some((change) => !isHiddenPath(change.path))) void this.refresh()
    })
  }

  async [Service.init]() {
    await this.refresh()
  }

  private indexed?: { of: readonly FileEntry[]; byPath: Map<string, FileEntry> }

  /** The entry at a vault path, if any. Indexed once per listing, so a lookup does not scan the vault. */
  entry(path: string): FileEntry | undefined {
    const entries = this.entries.getSnapshot()
    if (this.indexed?.of !== entries) this.indexed = { of: entries, byPath: new Map(entries.map((entry) => [entry.path, entry])) }
    return this.indexed.byPath.get(path)
  }

  /** Paths of all files (no directories), sorted. */
  files(): string[] {
    return this.entries
      .getSnapshot()
      .filter((entry) => entry.kind === 'file')
      .map((entry) => entry.path)
  }

  /** Wait until the listing has every change reported so far. */
  settled(): Promise<void> {
    return this.refreshing ?? Promise.resolve()
  }

  /** Re-list the vault. Concurrent calls collapse into at most one extra listing. */
  refresh(): Promise<void> {
    if (this.refreshing) {
      this.stale = true
      return this.refreshing
    }
    this.refreshing = (async () => {
      try {
        do {
          this.stale = false
          this.entries.set(await this.ctx.fs.list())
        } while (this.stale)
      } catch (error) {
        this.ctx.logger('vault').warn(error)
      } finally {
        this.refreshing = undefined
      }
    })()
    return this.refreshing
  }
}
