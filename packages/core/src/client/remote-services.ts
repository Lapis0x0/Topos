import type { Context } from '@topos/cordis'
import { FileSystem, LinkResolver, VaultOps, type FileEntry, type LinkTarget } from '../shared/index.ts'

/**
 * The vault file system on the client (`ctx.fs`), backed by the host over
 * RPC. The host's `fs/changed` events are re-emitted here, so client plugins
 * use `ctx.fs` and `fs/changed` exactly as host plugins do.
 */
export class RemoteFileSystem extends FileSystem {
  static inject = ['remote']

  private readonly host

  constructor(ctx: Context) {
    super(ctx)
    this.host = ctx.remote.service('fs')
    ctx.remote.subscribe('fs/changed', (changes) => ctx.emit('fs/changed', changes))
  }

  read(path: string): Promise<Uint8Array> {
    return this.host.read(path)
  }

  write(path: string, data: Uint8Array): Promise<void> {
    return this.host.write(path, data)
  }

  list(under?: string): Promise<FileEntry[]> {
    return under === undefined ? this.host.list() : this.host.list(under)
  }

  stat(path: string): Promise<FileEntry | null> {
    return this.host.stat(path)
  }

  rename(from: string, to: string): Promise<void> {
    return this.host.rename(from, to)
  }

  remove(path: string): Promise<void> {
    return this.host.remove(path)
  }

  trash(path: string): Promise<string> {
    return this.host.trash(path)
  }

  restore(trashed: string, path: string): Promise<void> {
    return this.host.restore(trashed, path)
  }

  mkdir(path: string): Promise<void> {
    return this.host.mkdir(path)
  }
}

/** Link resolution on the client (`ctx.links`), asked of the host over RPC. */
export class RemoteLinkResolver extends LinkResolver {
  static inject = ['remote']

  resolve(link: string, sourcePath: string): Promise<LinkTarget | null> {
    return this.ctx.remote.service('links').resolve(link, sourcePath)
  }
}

/** Vault operations on the client (`ctx.vaultOps`), run by the host. */
export class RemoteVaultOps extends VaultOps {
  static inject = ['remote']

  rename(from: string, to: string): Promise<{ updated: string[] }> {
    return this.ctx.remote.service('vault').rename(from, to)
  }
}
