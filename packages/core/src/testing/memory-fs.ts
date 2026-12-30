import type { Context } from '@topos/cordis'
import {
  FileSystem,
  TRASH,
  ToposError,
  basename,
  dirname,
  isHiddenPath,
  isWithin,
  normalizeVaultPath,
  type FileEntry,
  type FsChange,
} from '../shared/index.ts'

/**
 * An in-memory `FileSystem` for tests of client-side plugins. It reports its
 * own changes as `internal` and offers `external*` methods that change the
 * files the way another program would, reported as `external`.
 */
export class MemoryFileSystem extends FileSystem {
  private files = new Map<string, Uint8Array>()
  private dirs = new Set<string>()

  constructor(ctx: Context, initial: Record<string, string | Uint8Array> = {}) {
    super(ctx)
    for (const [path, content] of Object.entries(initial)) this.put(normalizeVaultPath(path), toBytes(content))
  }

  async read(path: string): Promise<Uint8Array> {
    const rel = normalizeVaultPath(path)
    const data = this.files.get(rel)
    if (!data) throw new ToposError(this.dirs.has(rel) ? 'IS_DIRECTORY' : 'NOT_FOUND', `not found: ${rel}`)
    return data.slice()
  }

  async write(path: string, data: Uint8Array): Promise<void> {
    const rel = normalizeVaultPath(path)
    const existed = this.files.has(rel)
    this.put(rel, data.slice())
    this.emit({ kind: existed ? 'modify' : 'create', path: rel, entryKind: 'file', origin: 'internal' })
  }

  async list(under = ''): Promise<FileEntry[]> {
    const entries: FileEntry[] = [
      ...[...this.dirs].map((path): FileEntry => ({ path, kind: 'directory', size: 0, mtime: 0 })),
      ...[...this.files].map(([path, data]): FileEntry => ({ path, kind: 'file', size: data.byteLength, mtime: 0 })),
    ]
    const inside = (path: string) => (under === '' ? path : path.startsWith(`${under}/`) ? path.slice(under.length + 1) : '')
    return entries
      .filter((entry) => inside(entry.path) !== '' && !isHiddenPath(inside(entry.path)))
      .sort((a, b) => (a.path < b.path ? -1 : 1))
  }

  async stat(path: string): Promise<FileEntry | null> {
    const rel = normalizeVaultPath(path)
    const data = this.files.get(rel)
    if (data) return { path: rel, kind: 'file', size: data.byteLength, mtime: 0 }
    return this.dirs.has(rel) ? { path: rel, kind: 'directory', size: 0, mtime: 0 } : null
  }

  async rename(from: string, to: string): Promise<void> {
    const source = normalizeVaultPath(from)
    const target = normalizeVaultPath(to)
    const entry = await this.stat(source)
    if (!entry) throw new ToposError('NOT_FOUND', `not found: ${source}`)
    if (await this.stat(target)) throw new ToposError('ALREADY_EXISTS', `already exists: ${target}`)
    this.move(source, target)
    this.emit({ kind: 'rename', path: target, oldPath: source, entryKind: entry.kind, origin: 'internal' })
  }

  async remove(path: string): Promise<void> {
    const rel = normalizeVaultPath(path)
    const entry = await this.stat(rel)
    if (!entry) throw new ToposError('NOT_FOUND', `not found: ${rel}`)
    this.drop(rel)
    this.emit({ kind: 'delete', path: rel, entryKind: entry.kind, origin: 'internal' })
  }

  async trash(path: string): Promise<string> {
    const rel = normalizeVaultPath(path)
    const entry = await this.stat(rel)
    if (!entry) throw new ToposError('NOT_FOUND', `not found: ${rel}`)
    let trashed = `${TRASH}/${basename(rel)}`
    for (let n = 1; await this.stat(trashed); n++) trashed = `${TRASH}/${n} ${basename(rel)}`
    this.move(rel, trashed)
    this.emit({ kind: 'delete', path: rel, entryKind: entry.kind, origin: 'internal' })
    return trashed
  }

  async restore(trashed: string, path: string): Promise<void> {
    const entry = await this.stat(trashed)
    if (!entry) throw new ToposError('NOT_FOUND', `not found: ${trashed}`)
    if (await this.stat(path)) throw new ToposError('ALREADY_EXISTS', `already exists: ${path}`)
    this.move(trashed, path)
    this.emit({ kind: 'create', path, entryKind: entry.kind, origin: 'internal' })
  }

  async mkdir(path: string): Promise<void> {
    const rel = normalizeVaultPath(path)
    if (this.dirs.has(rel)) return
    this.addDirs(rel)
    this.emit({ kind: 'create', path: rel, entryKind: 'directory', origin: 'internal' })
  }

  /** Change a file the way another program would. */
  externalWrite(path: string, content: string | Uint8Array): void {
    const rel = normalizeVaultPath(path)
    const existed = this.files.has(rel)
    this.put(rel, toBytes(content))
    this.emit({ kind: existed ? 'modify' : 'create', path: rel, entryKind: 'file', origin: 'external' })
  }

  /** Delete a file the way another program would. */
  externalRemove(path: string): void {
    const rel = normalizeVaultPath(path)
    this.drop(rel)
    this.emit({ kind: 'delete', path: rel, entryKind: 'file', origin: 'external' })
  }

  /** The current text of a file (for assertions). */
  text(path: string): string | undefined {
    const data = this.files.get(normalizeVaultPath(path))
    return data && new TextDecoder().decode(data)
  }

  private put(path: string, data: Uint8Array): void {
    this.files.set(path, data)
    this.addDirs(dirname(path))
  }

  private addDirs(dir: string): void {
    for (let d = dir; d !== ''; d = dirname(d)) this.dirs.add(d)
  }

  private drop(path: string): void {
    for (const key of [...this.files.keys()]) if (isWithin(key, path)) this.files.delete(key)
    for (const key of [...this.dirs]) if (isWithin(key, path)) this.dirs.delete(key)
  }

  private move(from: string, to: string): void {
    for (const [key, value] of [...this.files]) {
      if (!isWithin(key, from)) continue
      this.files.delete(key)
      this.put(to + key.slice(from.length), value)
    }
    for (const key of [...this.dirs]) {
      if (!isWithin(key, from)) continue
      this.dirs.delete(key)
      this.addDirs(to + key.slice(from.length))
    }
  }

  private emit(change: FsChange): void {
    this.ctx.emit('fs/changed', [change])
  }
}

function toBytes(content: string | Uint8Array): Uint8Array {
  return typeof content === 'string' ? new TextEncoder().encode(content) : content
}
