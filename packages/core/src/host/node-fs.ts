import { createHash, randomUUID } from 'node:crypto'
import { open, mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { join, relative, resolve, sep } from 'node:path'
import { watch } from 'chokidar'
import type { Context } from '@topos/cordis'
import {
  FileSystem,
  TRASH,
  ToposError,
  basename,
  dirname,
  extname,
  isHiddenPath,
  isWithin,
  normalizeVaultPath,
  type FileEntry,
  type FsChange,
} from '../shared/index.ts'

export interface NodeFileSystemConfig {
  /** Absolute path of the vault directory. */
  root: string
  /** How long a batch of watcher events is collected before `fs/changed` fires, in milliseconds. Default 50. */
  batchDelay?: number
}

/** How long an internal write is remembered, so the watcher's echo of it is not reported as external. */
const ECHO_WINDOW = 5000

interface RecentWrite {
  /** SHA-1 of every content written to the path within the window. */
  hashes: Set<string>
  /** Whether the path was removed, created as a directory or renamed away within the window. */
  structural: boolean
  at: number
}

/**
 * The vault file system on the host's disk (`ctx.fs`).
 *
 * Writes are atomic: bytes go to a temporary file under `.topos/tmp/`, which
 * is then renamed over the target. Every operation reports its own change as
 * `internal`; a watcher reports changes made by other programs as
 * `external`. The watcher also sees this service's own writes, so each write
 * is remembered for a few seconds by content hash and its echo is dropped.
 */
export class NodeFileSystem extends FileSystem {
  readonly root: string
  private recent = new Map<string, RecentWrite>()
  private pending: FsChange[] = []
  private flushTimer?: ReturnType<typeof setTimeout>
  private readonly batchDelay: number

  constructor(ctx: Context, config: NodeFileSystemConfig) {
    super(ctx)
    this.root = resolve(config.root)
    this.batchDelay = config.batchDelay ?? 50
  }

  async *[FileSystem.init]() {
    await mkdir(this.root, { recursive: true })
    const watcher = watch(this.root, {
      ignoreInitial: true,
      ignored: (path) => {
        const rel = relative(this.root, path)
        return rel !== '' && isHiddenPath(rel.split(sep).join('/'))
      },
    })
    watcher.on('add', (path) => void this.onWatch('create', 'file', path))
    watcher.on('change', (path) => void this.onWatch('modify', 'file', path))
    watcher.on('unlink', (path) => void this.onWatch('delete', 'file', path))
    watcher.on('addDir', (path) => void this.onWatch('create', 'directory', path))
    watcher.on('unlinkDir', (path) => void this.onWatch('delete', 'directory', path))
    watcher.on('error', (error) => this.ctx.logger('fs').warn(error))
    await new Promise<void>((done) => watcher.once('ready', done))
    yield async () => {
      clearTimeout(this.flushTimer)
      this.flush()
      await watcher.close()
    }
  }

  override async readRange(path: string, start: number, end: number): Promise<Uint8Array> {
    try {
      const file = await open(this.resolve(path))
      try {
        const buffer = new Uint8Array(Math.max(0, end - start))
        const { bytesRead } = await file.read(buffer, 0, buffer.byteLength, start)
        return buffer.subarray(0, bytesRead)
      } finally {
        await file.close()
      }
    } catch (error) {
      throw this.translate(error, path)
    }
  }

  async read(path: string): Promise<Uint8Array> {
    const abs = this.resolve(path)
    try {
      const buffer = await readFile(abs)
      return new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength)
    } catch (error) {
      throw this.translate(error, path)
    }
  }

  async write(path: string, data: Uint8Array): Promise<void> {
    const rel = normalizeVaultPath(path)
    if (rel === '') throw new ToposError('IS_DIRECTORY', 'cannot write the vault root')
    const abs = this.resolve(rel)
    const existed = await this.exists(abs)
    const tmpDir = join(this.root, '.topos', 'tmp')
    await mkdir(tmpDir, { recursive: true })
    const parents = await this.ensureParents(rel)
    const tmp = join(tmpDir, randomUUID())
    await writeFile(tmp, data)
    this.remember(rel, hashOf(data))
    try {
      await rename(tmp, abs)
    } catch (error) {
      await rm(tmp, { force: true })
      throw this.translate(error, rel)
    }
    this.emit([...parents, { kind: existed ? 'modify' : 'create', path: rel, entryKind: 'file', origin: 'internal' }])
  }

  async list(under = ''): Promise<FileEntry[]> {
    const entries: FileEntry[] = []
    const walk = async (dir: string): Promise<void> => {
      const items = await readdir(join(this.root, dir), { withFileTypes: true })
      await Promise.all(
        items.map(async (item) => {
          if (item.name.startsWith('.')) return
          const path = dir === '' ? item.name : `${dir}/${item.name}`
          if (item.isDirectory()) {
            entries.push({ path, kind: 'directory', size: 0, mtime: 0 })
            await walk(path)
          } else if (item.isFile()) {
            const info = await stat(join(this.root, path))
            entries.push({ path, kind: 'file', size: info.size, mtime: info.mtimeMs })
          }
        }),
      )
    }
    const start = normalizeVaultPath(under)
    if (start === '' || (await this.stat(start))?.kind === 'directory') await walk(start)
    return entries.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
  }

  async stat(path: string): Promise<FileEntry | null> {
    const rel = normalizeVaultPath(path)
    try {
      const info = await stat(this.resolve(rel))
      return info.isDirectory()
        ? { path: rel, kind: 'directory', size: 0, mtime: info.mtimeMs }
        : { path: rel, kind: 'file', size: info.size, mtime: info.mtimeMs }
    } catch (error) {
      if (isErrno(error, 'ENOENT')) return null
      throw this.translate(error, rel)
    }
  }

  async rename(from: string, to: string): Promise<void> {
    const source = normalizeVaultPath(from)
    const target = normalizeVaultPath(to)
    const info = await this.stat(source)
    if (!info) throw new ToposError('NOT_FOUND', `not found: ${source}`)
    if (await this.exists(this.resolve(target))) throw new ToposError('ALREADY_EXISTS', `already exists: ${target}`)
    const parents = await this.ensureParents(target)
    this.remember(source, null)
    this.remember(target, info.kind === 'file' ? hashOf(await this.read(source)) : null)
    await rename(this.resolve(source), this.resolve(target))
    this.emit([...parents, { kind: 'rename', path: target, oldPath: source, entryKind: info.kind, origin: 'internal' }])
  }

  async remove(path: string): Promise<void> {
    const rel = normalizeVaultPath(path)
    if (rel === '') throw new ToposError('INVALID_PATH', 'cannot remove the vault root')
    const info = await this.stat(rel)
    if (!info) throw new ToposError('NOT_FOUND', `not found: ${rel}`)
    this.remember(rel, null)
    await rm(this.resolve(rel), { recursive: true, force: true })
    this.emit([{ kind: 'delete', path: rel, entryKind: info.kind, origin: 'internal' }])
  }

  async trash(path: string): Promise<string> {
    const rel = normalizeVaultPath(path)
    if (rel === '') throw new ToposError('INVALID_PATH', 'cannot remove the vault root')
    const info = await this.stat(rel)
    if (!info) throw new ToposError('NOT_FOUND', `not found: ${rel}`)
    await mkdir(this.resolve(TRASH), { recursive: true })
    const name = basename(rel)
    const ext = info.kind === 'file' ? extname(rel) : ''
    const base = ext ? name.slice(0, -ext.length - 1) : name
    let trashed = `${TRASH}/${name}`
    for (let n = 1; await this.exists(this.resolve(trashed)); n++) trashed = `${TRASH}/${base} ${n}${ext && name.slice(base.length)}`
    this.remember(rel, null)
    await rename(this.resolve(rel), this.resolve(trashed))
    this.emit([{ kind: 'delete', path: rel, entryKind: info.kind, origin: 'internal' }])
    return trashed
  }

  async restore(trashed: string, path: string): Promise<void> {
    const source = normalizeVaultPath(trashed)
    const target = normalizeVaultPath(path)
    if (source === TRASH || !isWithin(source, TRASH)) throw new ToposError('INVALID_PATH', `not in the trash: ${source}`)
    const info = await this.stat(source)
    if (!info) throw new ToposError('NOT_FOUND', `not found: ${source}`)
    if (await this.exists(this.resolve(target))) throw new ToposError('ALREADY_EXISTS', `already exists: ${target}`)
    const parents = await this.ensureParents(target)
    this.remember(target, info.kind === 'file' ? hashOf(await this.read(source)) : null)
    await rename(this.resolve(source), this.resolve(target))
    this.emit([...parents, { kind: 'create', path: target, entryKind: info.kind, origin: 'internal' }])
  }

  async mkdir(path: string): Promise<void> {
    const rel = normalizeVaultPath(path)
    const abs = this.resolve(rel)
    const existed = await this.exists(abs)
    if (existed) {
      const info = await stat(abs)
      if (!info.isDirectory()) throw new ToposError('NOT_DIRECTORY', `not a directory: ${rel}`)
      return
    }
    const parents = await this.ensureParents(rel)
    this.remember(rel, null)
    await mkdir(abs, { recursive: true })
    this.emit([...parents, { kind: 'create', path: rel, entryKind: 'directory', origin: 'internal' }])
  }

  /** Create the missing parent directories of `rel`, returning their `create` changes. */
  private async ensureParents(rel: string): Promise<FsChange[]> {
    const missing: string[] = []
    for (let dir = dirname(rel); dir !== ''; dir = dirname(dir)) {
      if (await this.exists(this.resolve(dir))) break
      missing.unshift(dir)
    }
    for (const dir of missing) this.remember(dir, null)
    if (missing.length) await mkdir(this.resolve(missing[missing.length - 1]!), { recursive: true })
    return missing.map((path) => ({ kind: 'create', path, entryKind: 'directory', origin: 'internal' }))
  }

  /** Absolute disk path of a vault path; throws `INVALID_PATH` for anything outside the vault. */
  resolve(path: string): string {
    const rel = normalizeVaultPath(path)
    const abs = rel === '' ? this.root : join(this.root, ...rel.split('/'))
    if (abs !== this.root && !abs.startsWith(this.root + sep)) throw new ToposError('INVALID_PATH', `outside the vault: ${path}`)
    return abs
  }

  private async exists(abs: string): Promise<boolean> {
    try {
      await stat(abs)
      return true
    } catch {
      return false
    }
  }

  /** Remember an operation on `path`: a written content hash, or null for a structural change. */
  private remember(path: string, hash: string | null): void {
    const now = Date.now()
    for (const [key, value] of this.recent) if (now - value.at > ECHO_WINDOW) this.recent.delete(key)
    const entry = this.recent.get(path) ?? { hashes: new Set<string>(), structural: false, at: now }
    entry.at = now
    if (hash === null) entry.structural = true
    else entry.hashes.add(hash)
    this.recent.set(path, entry)
  }

  /** Whether a watcher event on `rel` is the echo of this service's own recent operation. */
  private async isEcho(kind: FsChange['kind'], entryKind: FsChange['entryKind'], rel: string): Promise<boolean> {
    const fresh = (entry: RecentWrite | undefined) => entry !== undefined && Date.now() - entry.at <= ECHO_WINDOW
    const own = this.recent.get(rel)
    if (kind === 'delete') {
      // removed by us, or inside a directory we removed or renamed away
      return [...this.recent].some(([path, entry]) => fresh(entry) && entry.structural && isWithin(rel, path))
    }
    if (!fresh(own)) return false
    if (entryKind === 'directory') return own!.structural
    try {
      return own!.hashes.has(hashOf(await readFile(join(this.root, ...rel.split('/')))))
    } catch {
      return false
    }
  }

  private async onWatch(kind: FsChange['kind'], entryKind: FsChange['entryKind'], abs: string): Promise<void> {
    const rel = relative(this.root, abs).split(sep).join('/')
    if (rel === '' || isHiddenPath(rel)) return
    if (await this.isEcho(kind, entryKind, rel)) return
    this.pending.push({ kind, path: rel, entryKind, origin: 'external' })
    clearTimeout(this.flushTimer)
    this.flushTimer = setTimeout(() => this.flush(), this.batchDelay)
  }

  private flush(): void {
    if (this.pending.length === 0) return
    this.emit(this.pending.splice(0))
  }

  private emit(changes: FsChange[]): void {
    this.ctx.emit('fs/changed', changes)
  }

  private translate(error: unknown, path: string): Error {
    if (error instanceof ToposError) return error
    if (isErrno(error, 'ENOENT')) return new ToposError('NOT_FOUND', `not found: ${path}`)
    if (isErrno(error, 'EISDIR')) return new ToposError('IS_DIRECTORY', `is a directory: ${path}`)
    if (isErrno(error, 'ENOTDIR')) return new ToposError('NOT_DIRECTORY', `not a directory: ${path}`)
    if (isErrno(error, 'EEXIST')) return new ToposError('ALREADY_EXISTS', `already exists: ${path}`)
    return error instanceof Error ? error : new Error(String(error))
  }
}

function hashOf(data: Uint8Array): string {
  return createHash('sha1').update(data).digest('hex')
}

function isErrno(error: unknown, code: string): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: unknown }).code === code
}
