import type { Context } from '@topos/cordis'
import { LinkResolver, isWithin, resolveLinkpath, splitLinktext, type FsChange, type LinkTarget } from '../shared/index.ts'

/**
 * Host-side link resolution (`ctx.links`), answered from a list of the
 * vault's files that follows `fs/changed`. This is the starting point of the
 * metadata index: phase 2 replaces the file list with the full index behind
 * the same `LinkResolver` interface.
 */
export class HostLinkResolver extends LinkResolver {
  static inject = ['fs']

  private files = new Set<string>()
  private ready: Promise<void>

  constructor(ctx: Context) {
    super(ctx)
    this.ready = this.reload()
    ctx.on('fs/changed', (changes) => this.apply(changes))
  }

  async resolve(link: string, sourcePath: string): Promise<LinkTarget | null> {
    await this.ready
    const { linkpath, subpath } = splitLinktext(link)
    const path = resolveLinkpath(linkpath, sourcePath, [...this.files])
    return path === null ? null : { path, subpath }
  }

  private async reload(): Promise<void> {
    const entries = await this.ctx.fs.list()
    this.files = new Set(entries.filter((entry) => entry.kind === 'file').map((entry) => entry.path))
  }

  private apply(changes: FsChange[]): void {
    for (const change of changes) {
      if (change.kind === 'rename' && change.oldPath !== undefined) {
        this.removeUnder(change.oldPath)
        if (change.entryKind === 'file') this.files.add(change.path)
        else void this.reload()
      } else if (change.kind === 'delete') {
        this.removeUnder(change.path)
      } else if (change.entryKind === 'file') {
        this.files.add(change.path)
      }
    }
  }

  private removeUnder(path: string): void {
    for (const file of this.files) if (isWithin(file, path)) this.files.delete(file)
  }
}
