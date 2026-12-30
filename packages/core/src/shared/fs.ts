import { Service, type Context } from '@topos/cordis'

/** One file or directory in the vault. */
export interface FileEntry {
  /** Vault path (see `normalizeVaultPath`). */
  path: string
  kind: 'file' | 'directory'
  /** Size in bytes; 0 for directories. */
  size: number
  /** Last modification time, milliseconds since the epoch. */
  mtime: number
}

/**
 * Who caused a change: `internal` when it went through a `FileSystem` write
 * (from any client), `external` when the watcher saw another program change
 * the vault.
 */
export type ChangeOrigin = 'internal' | 'external'

/** One change to the vault, as reported by the `fs/changed` event. */
export interface FsChange {
  kind: 'create' | 'modify' | 'delete' | 'rename'
  /** The path after the change (for `rename`, the new path). */
  path: string
  /** For `rename` only: the path before the change. */
  oldPath?: string
  entryKind: 'file' | 'directory'
  origin: ChangeOrigin
}

/** Where `trash` moves things, in the vault's root. */
export const TRASH = '.trash'

/** The operations of the vault file system, the same on the host and the client. */
export interface FileSystemApi {
  /** Read a file's bytes. Fails with `NOT_FOUND` or `IS_DIRECTORY`. */
  read(path: string): Promise<Uint8Array>
  /** Replace a file's bytes atomically, creating it and its parent directories when missing. */
  write(path: string, data: Uint8Array): Promise<void>
  /**
   * Every non-hidden file and directory in the vault, or in the folder
   * `under`, sorted by path. `under` may itself be hidden (a plugin's own
   * folder in `.topos/`); one that is not there has nothing in it.
   */
  list(under?: string): Promise<FileEntry[]>
  /** One entry, or null when nothing is at `path`. */
  stat(path: string): Promise<FileEntry | null>
  /** Move a file or directory. Fails with `ALREADY_EXISTS` when `to` is taken. */
  rename(from: string, to: string): Promise<void>
  /** Delete a file, or a directory with everything in it. */
  remove(path: string): Promise<void>
  /** Move a file or directory to the vault's trash (`.trash/`, as Obsidian does). Returns where it is now, for `restore`. */
  trash(path: string): Promise<string>
  /** Put back at `path` what `trash` moved to `trashed`. Fails with `ALREADY_EXISTS` when `path` is taken. */
  restore(trashed: string, path: string): Promise<void>
  /** Create a directory and its parents; an existing directory is fine. */
  mkdir(path: string): Promise<void>
}

/**
 * Service definition of the vault file system (`ctx.fs`). The host provides
 * it on top of the disk (`NodeFileSystem`); the client provides it on top of
 * RPC (`RemoteFileSystem`). Consumers only ever see this class, and learn about
 * changes through the `fs/changed` event on their own side.
 */
export abstract class FileSystem extends Service implements FileSystemApi {
  constructor(ctx: Context) {
    super(ctx, 'fs')
  }

  abstract read(path: string): Promise<Uint8Array>
  abstract write(path: string, data: Uint8Array): Promise<void>
  abstract list(under?: string): Promise<FileEntry[]>
  abstract stat(path: string): Promise<FileEntry | null>
  abstract rename(from: string, to: string): Promise<void>
  abstract remove(path: string): Promise<void>
  abstract trash(path: string): Promise<string>
  abstract restore(trashed: string, path: string): Promise<void>
  abstract mkdir(path: string): Promise<void>

  /** The bytes of a file from `start` up to `end`, for serving a long recording piece by piece. */
  async readRange(path: string, start: number, end: number): Promise<Uint8Array> {
    return (await this.read(path)).subarray(start, end)
  }
}

declare module '@topos/cordis' {
  interface Context {
    fs: FileSystem
  }

  interface Events {
    /** The vault changed. Emitted in batches; within a batch, changes are in the order they happened. */
    'fs/changed'(changes: FsChange[]): void
  }
}
