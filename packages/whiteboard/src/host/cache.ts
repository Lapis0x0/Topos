// What is made for boards once and kept on this device: the pictures of what
// they show (../ui/pictures/) — a PDF's pages, an image file, a page —, their
// typeset cards, and the images on the web that cards have shown. A board
// opened again, after a restart or in another window, shows them at once
// instead of making every one anew. All of it can be made again, so it has no
// business syncing.
//
// The host keeps it for every client: with each window writing a list of its
// own, the one written last would leave out what the others had kept, and
// nobody could say what it all takes.
//
// Pictures are kept in groups. A group is what is made, used and let go of as
// a whole — a version of a PDF (its pages), a version of an image file, a
// board (its cards) — and has a folder of its own: a file per picture, and the
// list of them, with each picture's size, what it was made from (`stamp`) and
// whatever its maker keeps beside it (`meta`). An index names the folders with
// when they were last used. An image on the web is a file by itself.
//
// A group's version is a number its maker chooses: a file's modification
// time, or a constant for a group that is never replaced as a whole (a
// board's cards, each of which says by its stamp whether it is still right).
// Renaming a file, or a sync that only touches its time, costs its pictures
// being made again; telling files apart by their contents would cost reading
// every one before a stored picture could be shown, which is what this is
// here to avoid.
//
// One limit holds for all of it, and a share of it is set aside for each part
// (`SHARES`). Past the limit, what was used longest ago goes first, of the
// parts that take more than their share: a part may use what the others leave
// free, and never pushes them out of what is theirs.

import { hashText } from '../domain/hash.ts'
import type { PrivateScope } from '../platform/types.ts'
import {
  CACHE_PARTS,
  DEFAULT_CACHE_LIMIT,
  type BoardCacheApi,
  type BoardCacheEvents,
  type CachePart,
  type CacheUsage,
  type PictureKind,
  type StoredPicture,
  type WebImage,
} from '../shared/cache.ts'

const INDEX_FILE = 'index.json'
const ENTRIES_FILE = 'entries.json'
const LIMIT_FILE = 'limit.json'
const WEB_ROOT = 'remote-images'
/** Raised whenever what is written changes shape: the folders of another
 * version are let go of whole, never read. */
const INDEX_VERSION = 3

const KINDS: Readonly<Record<PictureKind, { root: string; part: CachePart }>> = {
  pdf: { root: 'pdf-thumbnails', part: 'pdf' },
  image: { root: 'image-thumbnails', part: 'images' },
  page: { root: 'page-thumbnails', part: 'cards' },
  typeset: { root: 'card-typesets', part: 'cards' },
}
const PICTURE_KINDS = Object.keys(KINDS) as PictureKind[]

/** What of the limit nobody else takes from a part. Together they are the whole of it. */
const SHARES: Readonly<Record<CachePart, number>> = { cards: 0.4, pdf: 0.3, images: 0.15, web: 0.15 }

/** How long after a change the lists and the indexes are written: a spread's
 * pages come in one after another. */
const FLUSH_DELAY_MS = 1500
/** How often clients hear of what it takes, at most. */
const TELL_MS = 300
/** Images on the web remembered: the ones seen most recently. */
const MAX_WEB_IMAGES = 4000
/** Past this, an image is not kept: it stays the browser's. */
const MAX_WEB_IMAGE_BYTES = 16 * 1024 * 1024
/** Images fetched at once. */
const FETCHES = 2

type EntryRecord = StoredPicture & Readonly<{ bytes: number }>
type EntryList = Map<string, EntryRecord>

interface Group {
  readonly kind: PictureKind
  readonly group: string
  readonly version: number
  readonly dir: string
  /** What its folder takes: its pictures and, once written, their list. */
  bytes: number
  listBytes: number
  usedAt: number
  /** The pictures in the folder, in the order first written; read when first asked for. */
  entries: Promise<EntryList> | null
}

interface WebRecord {
  w: number
  h: number
  bytes: number
  usedAt: number
}

interface State {
  readonly groups: Readonly<Record<PictureKind, Map<string, Group>>>
  /** The longest unseen first. */
  readonly web: Map<string, WebRecord>
  limit: number | null
}

/** Something that can be let go of by itself; says how many bytes that freed. */
interface Item {
  part: CachePart
  usedAt: number
  drop(room: number): Promise<number>
}

export interface BoardCacheDeps {
  storage: PrivateScope
  /** The size of every file in a folder, by its key. */
  sizes(folder: string): Promise<[key: string, bytes: number][]>
  fetchImage(url: string): Promise<{ contentType: string | null; body: Uint8Array }>
  tell<K extends keyof BoardCacheEvents>(topic: K, payload: BoardCacheEvents[K]): void
  reportError(stage: string, error: unknown): void
}

export class BoardCache implements BoardCacheApi {
  private state: Promise<State> | null = null
  /** Everything that changes what is kept, one after another, so that a
   * folder is never removed under a picture being written into it. */
  private work: Promise<unknown> = Promise.resolve()
  /** Groups whose list has changed since it was written. */
  private readonly unlisted = new Set<Group>()
  /** The indexes that have. */
  private readonly unindexed = new Set<PictureKind | 'web'>()
  private flushTimer: ReturnType<typeof setTimeout> | undefined
  private tellTimer: ReturnType<typeof setTimeout> | undefined
  /** Images on the web to fetch, and those being fetched. */
  private readonly wanted = new Set<string>()
  private readonly fetching = new Set<string>()
  private disposed = false

  constructor(private readonly deps: BoardCacheDeps) {}

  // --- pictures

  async cachedPictures(kind: PictureKind, group: string, version: number): Promise<[string, StoredPicture][]> {
    const stored = await this.current(kind, group, version, false)
    if (!stored) return []
    this.touch(stored)
    return [...(await this.entryList(stored))].map(([key, { width, height, stamp, meta }]) => [key, { width, height, stamp, meta }])
  }

  async cachedPicture(kind: PictureKind, group: string, version: number, key: string): Promise<Uint8Array | null> {
    const stored = await this.current(kind, group, version, false)
    if (!stored) return null
    this.touch(stored)
    const entry = (await this.entryList(stored)).get(key)
    if (!entry) return null
    const data = await this.deps.storage.readBinary(entryKey(stored, key))
    if (data?.byteLength === entry.bytes) return new Uint8Array(data)
    return this.readAgain(stored, key)
  }

  /**
   * A picture that is not what was written, in its turn: one that was only
   * being written over is there by then. Any other is let go of, so that it
   * is made anew once rather than read in vain every time.
   */
  private async readAgain(stored: Group, key: string): Promise<Uint8Array | null> {
    let read: Uint8Array | null = null
    await this.enqueue('picture read', async () => {
      const entry = (await this.entryList(stored)).get(key)
      if (!entry) return
      const data = await this.deps.storage.readBinary(entryKey(stored, key))
      if (data?.byteLength === entry.bytes) read = new Uint8Array(data)
      else await this.dropEntry(stored, key, data?.byteLength ?? 0)
      this.tellUsage()
    })
    return read
  }

  dropCachedPicture(kind: PictureKind, group: string, version: number, key: string): void {
    void this.enqueue('picture drop', async () => {
      const stored = await this.current(kind, group, version, false)
      if (stored) await this.dropEntry(stored, key)
      this.tellUsage()
    })
  }

  cachePicture(kind: PictureKind, group: string, version: number, key: string, data: Uint8Array, picture: StoredPicture): void {
    void this.enqueue('picture write', async () => {
      const stored = await this.current(kind, group, version, true)
      if (!stored) return
      const entries = await this.entryList(stored)
      await this.deps.storage.writeBinary(entryKey(stored, key), toBuffer(data))
      stored.bytes += data.byteLength - (entries.get(key)?.bytes ?? 0)
      const { width, height, stamp, meta } = picture
      entries.set(key, { width, height, stamp, meta, bytes: data.byteLength })
      this.unlisted.add(stored)
      this.touch(stored)
      await this.trim()
      this.tellUsage()
    })
  }

  keepCachedPictures(kind: PictureKind, group: string, version: number, keys: readonly string[]): void {
    void this.enqueue('picture keep', async () => {
      const stored = await this.current(kind, group, version, false)
      if (!stored) return
      const kept = new Set(keys)
      for (const key of [...(await this.entryList(stored)).keys()]) if (!kept.has(key)) await this.dropEntry(stored, key)
      this.tellUsage()
    })
  }

  // --- images on the web

  async cachedWebImages(): Promise<[string, WebImage][]> {
    return [...(await this.load()).web].map(([key, record]) => [key, shownOf(record)])
  }

  async cachedWebImage(key: string): Promise<Uint8Array | null> {
    const record = (await this.load()).web.get(key)
    if (!record || record.bytes === 0) return null
    const data = await this.deps.storage.readBinary(webKey(key))
    // `bytes` may have changed while it was read
    if (data && data.byteLength === record.bytes) return new Uint8Array(data)
    // gone or spoilt under the index: the browser shows it until it is fetched again
    record.bytes = 0
    this.mark('web')
    this.tellUsage()
    this.deps.tell('whiteboard/web-images', { images: [[key, shownOf(record)]] })
    return null
  }

  webImageShown(key: string, w: number, h: number): void {
    if (!(w > 0) || !(h > 0)) return
    void this.enqueue('web image', async () => {
      const { web } = await this.load()
      const known = web.get(key)
      const record = { w, h, bytes: known?.bytes ?? 0, usedAt: Date.now() }
      web.delete(key)
      web.set(key, record)
      for (const [oldest, gone] of web) {
        if (web.size <= MAX_WEB_IMAGES) break
        await this.dropWebImage(oldest, gone)
        web.delete(oldest)
      }
      this.mark('web')
      if (known?.w !== w || known.h !== h) this.deps.tell('whiteboard/web-images', { images: [[key, shownOf(record)]] })
      if (record.bytes > 0) return
      this.wanted.add(key)
      this.fetchWanted()
    })
  }

  /** Fetches what is wanted, a few at a time. */
  private fetchWanted(): void {
    for (const key of this.wanted) {
      if (this.disposed || this.fetching.size >= FETCHES) return
      this.wanted.delete(key)
      if (this.fetching.has(key)) continue
      this.fetching.add(key)
      void this.fetchImage(key).finally(() => {
        this.fetching.delete(key)
        this.fetchWanted()
      })
    }
  }

  private async fetchImage(key: string): Promise<void> {
    let body: Uint8Array
    try {
      const response = await this.deps.fetchImage(key)
      if (response.contentType !== null && !/^image\//i.test(response.contentType)) return
      body = response.body
    } catch {
      // offline, or refused: the browser goes on showing it
      return
    }
    if (this.disposed || body.byteLength === 0 || body.byteLength > MAX_WEB_IMAGE_BYTES) return
    await this.enqueue('web image write', async () => {
      const record = (await this.load()).web.get(key)
      if (!record) return
      await this.deps.storage.writeBinary(webKey(key), toBuffer(body))
      record.bytes = body.byteLength
      this.mark('web')
      await this.trim()
      if (record.bytes > 0) this.deps.tell('whiteboard/web-images', { images: [[key, shownOf(record)]] })
      this.tellUsage()
    })
  }

  // --- what it takes

  cacheUsage(): Promise<CacheUsage> {
    return this.answer(async (state) => {
      await this.measure(state)
      await this.trim()
    })
  }

  setCacheLimit(limit: number | null): Promise<CacheUsage> {
    return this.answer(async (state) => {
      state.limit = limitOf({ bytes: limit })
      await this.deps.storage.writeJson(LIMIT_FILE, { bytes: state.limit })
      await this.trim()
    })
  }

  clearCache(): Promise<CacheUsage> {
    return this.answer(async ({ groups, web }) => {
      this.unlisted.clear()
      for (const kind of PICTURE_KINDS) {
        groups[kind].clear()
        this.unindexed.delete(kind)
        await this.deps.storage.remove(KINDS[kind].root)
      }
      await this.deps.storage.remove(WEB_ROOT)
      // how large they are is none of the content, and open boards are laid out by it
      const gone = [...web].filter(([, { bytes }]) => bytes > 0)
      for (const [, record] of gone) record.bytes = 0
      await this.writeWebIndex(web)
      this.deps.tell('whiteboard/web-images', { images: gone.map(([key, record]) => [key, shownOf(record)]), cleared: true })
    })
  }

  /** Do `operation` in its turn, and say what is kept after it, to the asker and to every client. */
  private async answer(operation: (state: State) => Promise<void>): Promise<CacheUsage> {
    const run = this.work.then(async () => {
      const state = await this.load()
      await operation(state)
      return usageOf(state)
    })
    this.work = run.catch(() => undefined)
    const usage = await run
    this.deps.tell('whiteboard/cache', usage)
    return usage
  }

  private tellUsage(): void {
    if (this.tellTimer !== undefined || this.disposed) return
    this.tellTimer = setTimeout(() => {
      this.tellTimer = undefined
      void this.load().then((state) => this.disposed || this.deps.tell('whiteboard/cache', usageOf(state)))
    }, TELL_MS)
  }

  /** Lets go of what was used longest ago until all of it is within the limit. */
  private async trim(): Promise<void> {
    const state = await this.load()
    const { limit } = state
    if (limit === null) return
    const taken = { ...usageOf(state).bytes }
    let total = CACHE_PARTS.reduce((sum, part) => sum + taken[part], 0)
    if (total <= limit) return
    const dropped: [string, WebImage][] = []
    const items = this.items(state, dropped)
    while (total > limit) {
      // one of them takes more than its share, the shares being the whole limit
      const at = items.findIndex(({ part }) => taken[part] > SHARES[part] * limit)
      if (at < 0) break
      const item = items.splice(at, 1)[0]!
      const freed = await item.drop(total - limit)
      total -= freed
      taken[item.part] -= freed
    }
    if (dropped.length > 0) {
      this.mark('web')
      this.deps.tell('whiteboard/web-images', { images: dropped })
    }
    this.tellUsage()
  }

  /** What there is to let go of, the longest unused first. */
  private items({ groups, web }: State, dropped: [string, WebImage][]): Item[] {
    const all = PICTURE_KINDS.flatMap((kind) => [...groups[kind].values()]).sort((a, b) => a.usedAt - b.usedAt)
    const items = all.map((stored): Item => ({
      part: KINDS[stored.kind].part,
      usedAt: stored.usedAt,
      // what is in use may be larger than there is room for: as much of it stays as fits
      drop: (room) =>
        all.findLast(({ kind }) => KINDS[kind].part === KINDS[stored.kind].part) === stored
          ? this.shrinkGroup(groups[stored.kind], stored, room)
          : this.dropGroup(groups[stored.kind], stored),
    }))
    for (const [key, record] of web) {
      if (record.bytes === 0) continue
      const drop = async () => {
        const freed = await this.dropWebImage(key, record)
        dropped.push([key, shownOf(record)])
        return freed
      }
      items.push({ part: 'web', usedAt: record.usedAt, drop })
    }
    return items.sort((a, b) => a.usedAt - b.usedAt)
  }

  /** Lets go of `room` bytes of a group, the pictures written last first: a
   * board's cards are read from the first on. */
  private async shrinkGroup(groups: Map<string, Group>, stored: Group, room: number): Promise<number> {
    const before = stored.bytes
    const entries = await this.entryList(stored)
    for (const key of [...entries.keys()].reverse()) {
      if (before - stored.bytes >= room) break
      await this.dropEntry(stored, key)
    }
    if (entries.size === 0) {
      await this.dropGroup(groups, stored)
      return before
    }
    return before - stored.bytes
  }

  private async dropGroup(groups: Map<string, Group>, stored: Group): Promise<number> {
    if (groups.get(stored.group) === stored) groups.delete(stored.group)
    this.unlisted.delete(stored)
    this.mark(stored.kind)
    await this.deps.storage.remove(folderOf(stored))
    return stored.bytes
  }

  /** Lets go of a picture; `taken` is what its file takes, where that is not what was written. */
  private async dropEntry(stored: Group, key: string, taken?: number): Promise<void> {
    const entries = await this.entryList(stored)
    const entry = entries.get(key)
    if (!entry) return
    entries.delete(key)
    stored.bytes -= taken ?? entry.bytes
    this.unlisted.add(stored)
    this.mark(stored.kind)
    await this.deps.storage.removeFile(entryKey(stored, key))
  }

  /** Lets go of an image's bytes; its size stays. */
  private async dropWebImage(key: string, record: WebRecord): Promise<number> {
    const { bytes } = record
    record.bytes = 0
    if (bytes > 0) await this.deps.storage.removeFile(webKey(key))
    return bytes
  }

  // --- groups

  /**
   * The stored group for this version of `group`: made when `create`, null
   * when there is none or a newer one is stored (the asker read its source
   * before it changed). An older version is removed.
   */
  private async current(kind: PictureKind, group: string, version: number, create: boolean): Promise<Group | null> {
    const groups = (await this.load()).groups[kind]
    const stored = groups.get(group)
    if (stored?.version === version) return stored
    if (stored && stored.version > version) return null
    if (stored) {
      groups.delete(group)
      void this.enqueue('picture remove', async () => void (await this.dropGroup(groups, stored)))
      this.tellUsage()
    }
    if (!create) return null
    const made: Group = {
      kind,
      group,
      version,
      // plain letters and digits, which a vault path is not
      dir: hashText(`${version}\n${group}`),
      bytes: 0,
      listBytes: 0,
      usedAt: Date.now(),
      entries: Promise.resolve(new Map()),
    }
    groups.set(group, made)
    return made
  }

  private touch(stored: Group): void {
    stored.usedAt = Date.now()
    this.mark(stored.kind)
  }

  private entryList(stored: Group): Promise<EntryList> {
    stored.entries ??= this.deps.storage
      .readJson(`${folderOf(stored)}/${ENTRIES_FILE}`)
      .then(parseEntries)
      .catch((error: unknown) => {
        this.deps.reportError('picture list', error)
        return new Map<string, EntryRecord>()
      })
    return stored.entries
  }

  // --- the disk

  private load(): Promise<State> {
    this.state ??= this.read()
    return this.state
  }

  private async read(): Promise<State> {
    const json = async (key: string) => {
      try {
        return await this.deps.storage.readJson(key)
      } catch (error) {
        // unreadable: started over without it
        this.deps.reportError(key, error)
        return null
      }
    }
    const state: State = {
      groups: { pdf: new Map(), image: new Map(), page: new Map(), typeset: new Map() },
      web: new Map(),
      limit: limitOf(await json(LIMIT_FILE)),
    }
    for (const kind of PICTURE_KINDS) {
      for (const stored of indexed(kind, await json(`${KINDS[kind].root}/${INDEX_FILE}`))) state.groups[kind].set(stored.group, stored)
    }
    const web = await json(`${WEB_ROOT}/${INDEX_FILE}`)
    for (const [key, value] of Object.entries(isObject(web) ? web : {})) {
      const record = webRecord(value)
      if (record) state.web.set(key, record)
    }
    await this.measure(state)
    // the limit may be a new one
    void this.enqueue('cache trim', () => this.trim())
    return state
  }

  /**
   * Make the numbers those of the disk, and let go of the files no index
   * names: written before an index that never got written, or by another
   * version of this.
   */
  private async measure({ groups, web }: State): Promise<void> {
    for (const kind of PICTURE_KINDS) {
      const { root } = KINDS[kind]
      const taken = new Map<string, { bytes: number; listBytes: number }>()
      for (const [key, bytes] of await this.deps.sizes(root)) {
        const [dir, file] = key.slice(root.length + 1).split('/')
        if (dir === undefined || file === undefined) continue
        const folder = taken.get(dir) ?? { bytes: 0, listBytes: 0 }
        taken.set(dir, { bytes: folder.bytes + bytes, listBytes: file === ENTRIES_FILE ? bytes : folder.listBytes })
      }
      for (const stored of [...groups[kind].values()]) {
        const folder = taken.get(stored.dir)
        taken.delete(stored.dir)
        if (folder) Object.assign(stored, folder)
        else {
          // removed by somebody else
          groups[kind].delete(stored.group)
          this.unlisted.delete(stored)
          this.mark(kind)
        }
      }
      for (const dir of taken.keys()) await this.deps.storage.remove(`${root}/${dir}`)
    }
    const files = new Map(await this.deps.sizes(WEB_ROOT))
    files.delete(`${WEB_ROOT}/${INDEX_FILE}`)
    for (const [key, record] of web) {
      // one that is not what was written goes with the strays
      if (files.get(webKey(key)) === record.bytes) files.delete(webKey(key))
      else record.bytes = 0
    }
    for (const stray of files.keys()) await this.deps.storage.removeFile(stray)
  }

  private mark(index: PictureKind | 'web'): void {
    this.unindexed.add(index)
    if (this.flushTimer !== undefined || this.disposed) return
    this.flushTimer = setTimeout(() => {
      this.flushTimer = undefined
      void this.enqueue('cache index', () => this.flush())
    }, FLUSH_DELAY_MS)
  }

  private async flush(): Promise<void> {
    const { groups, web } = await this.load()
    for (const stored of [...this.unlisted]) {
      this.unlisted.delete(stored)
      if (groups[stored.kind].get(stored.group) !== stored) continue
      const text = JSON.stringify(Object.fromEntries(await this.entryList(stored)))
      await this.deps.storage.writeText(`${folderOf(stored)}/${ENTRIES_FILE}`, text)
      const listBytes = new TextEncoder().encode(text).byteLength
      stored.bytes += listBytes - stored.listBytes
      stored.listBytes = listBytes
      this.tellUsage()
    }
    // the lists take room too
    await this.trim()
    for (const index of [...this.unindexed]) {
      this.unindexed.delete(index)
      if (index === 'web') {
        await this.writeWebIndex(web)
        continue
      }
      const records = [...groups[index].values()].map(({ group, dir, version, bytes, usedAt }) => [group, { dir, version, bytes, usedAt }])
      await this.deps.storage.writeJson(`${KINDS[index].root}/${INDEX_FILE}`, {
        version: INDEX_VERSION,
        groups: Object.fromEntries(records) as object,
      })
    }
  }

  private async writeWebIndex(web: State['web']): Promise<void> {
    this.unindexed.delete('web')
    if (web.size === 0) return
    const records = [...web].map(([key, { w, h, bytes, usedAt }]) => [key, [w, h, bytes, usedAt]] as const)
    await this.deps.storage.writeJson(`${WEB_ROOT}/${INDEX_FILE}`, Object.fromEntries(records))
  }

  private enqueue(stage: string, operation: () => Promise<void>): Promise<void> {
    const run = this.work.then(operation).catch((error: unknown) => this.deps.reportError(stage, error))
    this.work = run
    return run
  }

  /** Write what is not written yet. */
  async dispose(): Promise<void> {
    this.disposed = true
    clearTimeout(this.flushTimer)
    clearTimeout(this.tellTimer)
    this.wanted.clear()
    await this.work
    if (!this.state) return
    do {
      await this.enqueue('cache index', () => this.flush())
    } while (this.unlisted.size > 0)
  }
}

const folderOf = ({ kind, dir }: Group) => `${KINDS[kind].root}/${dir}`
const entryKey = (stored: Group, key: string) => `${folderOf(stored)}/${hashText(key)}`
const webKey = (key: string) => `${WEB_ROOT}/${hashText(key)}`
/** The bytes alone: what Node reads and receives is a part of a larger buffer, which its own `slice` does not copy. */
const toBuffer = (data: Uint8Array) => new Uint8Array(data).buffer
const shownOf = ({ w, h, bytes }: WebRecord): WebImage => ({ w, h, bytes })

function usageOf({ groups, web, limit }: State): CacheUsage {
  const bytes = { cards: 0, pdf: 0, images: 0, web: 0 }
  for (const kind of PICTURE_KINDS) for (const stored of groups[kind].values()) bytes[KINDS[kind].part] += stored.bytes
  for (const record of web.values()) bytes.web += record.bytes
  return { limit, bytes }
}

function limitOf(stored: unknown): number | null {
  const bytes = isObject(stored) ? stored.bytes : undefined
  if (bytes === null) return null
  return typeof bytes === 'number' && Number.isFinite(bytes) && bytes > 0 ? bytes : DEFAULT_CACHE_LIMIT
}

function parseEntries(stored: unknown): EntryList {
  const entries: EntryList = new Map()
  for (const [key, value] of Object.entries(isObject(stored) ? stored : {})) {
    if (!isObject(value)) continue
    const { width, height, stamp, meta, bytes } = value
    if (typeof width !== 'number' || typeof height !== 'number' || typeof stamp !== 'string' || typeof bytes !== 'number') continue
    entries.set(key, { width, height, stamp, meta: meta ?? null, bytes })
  }
  return entries
}

/** The groups an index names. Another version's names none: its folders are let go of as strays. */
function indexed(kind: PictureKind, stored: unknown): Group[] {
  if (!isObject(stored) || stored.version !== INDEX_VERSION || !isObject(stored.groups)) return []
  return Object.entries(stored.groups).flatMap(([group, value]): Group[] => {
    if (!isObject(value)) return []
    const { dir, version, usedAt } = value
    if (typeof dir !== 'string' || !/^[a-z0-9]+$/.test(dir) || typeof version !== 'number' || typeof usedAt !== 'number') return []
    return [{ kind, group, dir, version, usedAt, bytes: 0, listBytes: 0, entries: null }]
  })
}

function webRecord(value: unknown): WebRecord | null {
  if (!Array.isArray(value)) return null
  // an index from before there was one limit for everything has no times
  const [w, h, bytes, usedAt = 0] = value as unknown[]
  if (typeof w !== 'number' || typeof h !== 'number' || w <= 0 || h <= 0) return null
  return { w, h, bytes: typeof bytes === 'number' ? bytes : 0, usedAt: typeof usedAt === 'number' ? usedAt : 0 }
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
