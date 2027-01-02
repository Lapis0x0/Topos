import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Context } from '@topos/cordis'
import { MemoryFileSystem } from '@topos/core/testing'
import type { BoardCacheEvents, CacheUsage, StoredPicture } from '../shared/cache.ts'
import { hashText } from '../domain/hash.ts'
import { createPrivateScope } from '../shared/storage.ts'
import { BoardCache } from './cache.ts'

const FOLDER = '.topos/cache/whiteboard'
const bytes = (length: number) => new Uint8Array(length)
const geometry = { width: 595, height: 842, transform: [1, 0, 0, -1, 0, 842] }
const page = (stamp = '', meta: unknown = geometry): StoredPicture => ({ width: 160, height: 226, stamp, meta })
const totalOf = ({ bytes: { cards, pdf, images, web } }: CacheUsage) => cards + pdf + images + web

async function disk(files: Record<string, string | Uint8Array> = {}) {
  const root = new Context()
  await root.use(MemoryFileSystem, files)
  const paths = async () =>
    (await root.fs.list(FOLDER)).filter(({ kind }) => kind === 'file').map(({ path }) => path.slice(FOLDER.length + 1))
  const open = (image = bytes(3)) => {
    const told: { topic: string; payload: unknown }[] = []
    const reportError = vi.fn()
    const fetchImage = vi.fn(async (_url: string) => ({ contentType: 'image/png' as string | null, body: image }))
    const cache = new BoardCache({
      storage: createPrivateScope(root, FOLDER),
      sizes: async (folder) =>
        (await root.fs.list(`${FOLDER}/${folder}`))
          .filter(({ kind }) => kind === 'file')
          .map(({ path, size }) => [path.slice(FOLDER.length + 1), size]),
      fetchImage,
      tell: <K extends keyof BoardCacheEvents>(topic: K, payload: BoardCacheEvents[K]) => void told.push({ topic, payload }),
      reportError,
    })
    return { cache, told, reportError, fetchImage }
  }
  return { root, paths, open }
}

/** Lets everything queued land, and the lists be written. */
async function settle(): Promise<void> {
  for (let i = 0; i < 3; i++) await vi.advanceTimersByTimeAsync(2000)
}
const keysOf = async (cache: BoardCache, kind: 'pdf' | 'typeset' | 'image', group: string, version = 1) =>
  (await cache.cachedPictures(kind, group, version)).map(([key]) => key)

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('pictures kept for boards', () => {
  it('are there again after a restart, also those written just before', async () => {
    const { open } = await disk()
    const { cache, reportError } = open()
    cache.cachePicture('pdf', 'a.pdf', 1, '3', bytes(10), page())
    cache.cachePicture('pdf', 'a.pdf', 1, '7', bytes(10), page())
    await cache.dispose()

    const later = open().cache
    expect(await later.cachedPictures('pdf', 'a.pdf', 1)).toEqual([
      ['3', page()],
      ['7', page()],
    ])
    expect((await later.cachedPicture('pdf', 'a.pdf', 1, '7'))?.byteLength).toBe(10)
    expect(reportError).not.toHaveBeenCalled()
  })

  it('are the bytes that came, which Node hands over as a part of a larger buffer', async () => {
    const { open, root } = await disk()
    const { cache } = open()
    const sent = Buffer.from('..a picture..').subarray(2, 11)
    cache.cachePicture('pdf', 'a.pdf', 1, '1', sent, page())
    await settle()
    const read = vi.spyOn(root.fs, 'read').mockResolvedValue(Buffer.from('..a picture..').subarray(2, 11))
    expect(Buffer.from((await cache.cachedPicture('pdf', 'a.pdf', 1, '1'))!).toString()).toBe('a picture')
    read.mockRestore()
    expect(Buffer.from((await cache.cachedPicture('pdf', 'a.pdf', 1, '1'))!).toString()).toBe('a picture')
  })

  it('are let go of when they are not as they were written, and made anew once', async () => {
    const { open, root, paths } = await disk()
    const first = open().cache
    for (const key of ['long', 'gone', 'good']) first.cachePicture('pdf', 'a.pdf', 1, key, bytes(10), page())
    await first.dispose()
    const files = (await paths()).filter((path) => !path.endsWith('.json'))
    // `long` and `gone`, in the order written
    const fileOf = (key: string) => files.find((path) => path.endsWith(`/${hashText(key)}`))!
    await root.fs.write(`${FOLDER}/${fileOf('long')}`, bytes(500))
    await root.fs.remove(`${FOLDER}/${fileOf('gone')}`)

    const { cache, reportError } = open()
    const before = totalOf(await cache.cacheUsage())
    expect(await cache.cachedPicture('pdf', 'a.pdf', 1, 'long')).toBeNull()
    expect(await cache.cachedPicture('pdf', 'a.pdf', 1, 'gone')).toBeNull()
    expect(await cache.cachedPicture('pdf', 'a.pdf', 1, 'good')).toEqual(bytes(10))
    expect(await keysOf(cache, 'pdf', 'a.pdf')).toEqual(['good'])
    expect(await paths()).not.toContain(fileOf('long'))
    expect(before - totalOf(await cache.cacheUsage())).toBe(500)
    const read = vi.spyOn(root.fs, 'read')
    expect(await cache.cachedPicture('pdf', 'a.pdf', 1, 'long')).toBeNull()
    expect(read).not.toHaveBeenCalled()

    cache.cachePicture('pdf', 'a.pdf', 1, 'long', bytes(12), page())
    await settle()
    expect(await cache.cachedPicture('pdf', 'a.pdf', 1, 'long')).toEqual(bytes(12))
    // one of the right length that is no picture is told by who cannot read it
    cache.dropCachedPicture('pdf', 'a.pdf', 1, 'good')
    await settle()
    expect(await keysOf(cache, 'pdf', 'a.pdf')).toEqual(['long'])
    expect(reportError).not.toHaveBeenCalled()
  })

  it('go with an older version of their group', async () => {
    const { open, paths } = await disk()
    const { cache } = open()
    cache.cachePicture('pdf', 'a.pdf', 1, '1', bytes(10), page())
    await settle()
    const old = (await paths()).filter((path) => !path.endsWith('index.json'))
    expect(await keysOf(cache, 'pdf', 'a.pdf', 2)).toEqual([])
    await settle()
    const now = await paths()
    for (const path of old) expect(now).not.toContain(path)
    // an asker holding the old version gets nothing either
    cache.cachePicture('pdf', 'a.pdf', 2, '1', bytes(10), page())
    await settle()
    expect(await keysOf(cache, 'pdf', 'a.pdf', 1)).toEqual([])
    expect(await keysOf(cache, 'pdf', 'a.pdf', 2)).toEqual(['1'])
  })

  it('are written over under their key, and kept as they are told', async () => {
    const { open } = await disk()
    const { cache } = open()
    for (const id of ['n1', 'n2', 'n3']) cache.cachePicture('typeset', 'b.yoloboard', 0, id, bytes(10), page('old', null))
    cache.cachePicture('typeset', 'b.yoloboard', 0, 'n2', bytes(25), page('new', null))
    cache.keepCachedPictures('typeset', 'b.yoloboard', 0, ['n2'])
    await settle()
    expect(await cache.cachedPictures('typeset', 'b.yoloboard', 0)).toEqual([['n2', page('new', null)]])
    expect((await cache.cachedPicture('typeset', 'b.yoloboard', 0, 'n2'))?.byteLength).toBe(25)
    expect(await cache.cachedPicture('typeset', 'b.yoloboard', 0, 'n1')).toBeNull()
  })

  it('leave nothing of what no index names, as what an older version wrote', async () => {
    const { open, paths } = await disk({
      [`${FOLDER}/pdf-thumbnails/index.json`]: JSON.stringify({ version: 2, files: { 'a.pdf': { dir: 'abc' } } }),
      [`${FOLDER}/pdf-thumbnails/abc/1`]: bytes(10),
      [`${FOLDER}/board-cameras.json`]: '{}',
    })
    expect(totalOf(await open().cache.cacheUsage())).toBe(0)
    expect(await paths()).toEqual(['board-cameras.json', 'pdf-thumbnails/index.json'])
  })

  it('are all counted, by whichever window they come from', async () => {
    const { open } = await disk()
    const { cache } = open()
    for (let i = 0; i < 20; i++) {
      cache.cachePicture('typeset', 'a.yoloboard', 0, `a${i}`, bytes(10), page('', null))
      cache.cachePicture('pdf', 'b.pdf', 1, `b${i}`, bytes(10), page('', null))
    }
    await cache.dispose()
    const later = open().cache
    expect(await keysOf(later, 'typeset', 'a.yoloboard', 0)).toHaveLength(20)
    expect(await keysOf(later, 'pdf', 'b.pdf')).toHaveLength(20)
  })
})

describe('the limit', () => {
  /** Lists take some bytes too, which these numbers leave room for. */
  const KB = 1024
  const fill = async (cache: BoardCache, kind: 'pdf' | 'typeset' | 'image', group: string, size: number) => {
    await vi.advanceTimersByTimeAsync(10)
    cache.cachePicture(kind, group, 1, '1', bytes(size), page('', null))
    await settle()
  }

  it('lets go of what was used longest ago, whole', async () => {
    const { open } = await disk()
    const { cache } = open()
    await fill(cache, 'pdf', 'old.pdf', 20 * KB)
    await fill(cache, 'pdf', 'used.pdf', 20 * KB)
    await fill(cache, 'pdf', 'new.pdf', 20 * KB)
    // used again: now newer than the others
    await cache.cachedPicture('pdf', 'old.pdf', 1, '1')
    const usage = await cache.setCacheLimit(50 * KB)
    expect(totalOf(usage)).toBeLessThanOrEqual(50 * KB)
    expect(await keysOf(cache, 'pdf', 'used.pdf')).toEqual([])
    expect(await keysOf(cache, 'pdf', 'old.pdf')).toEqual(['1'])
    expect(await keysOf(cache, 'pdf', 'new.pdf')).toEqual(['1'])
  })

  it('lends a part what the others leave free, and takes it back from that part alone', async () => {
    const { open } = await disk()
    const { cache } = open()
    await cache.setCacheLimit(100 * KB)
    // far more than the cards' own share, as nobody else needs it
    for (let i = 0; i < 9; i++) await fill(cache, 'typeset', `${i}.yoloboard`, 10 * KB)
    expect((await cache.cacheUsage()).bytes.cards).toBeGreaterThan(90 * KB)
    for (let i = 0; i < 4; i++) await fill(cache, 'pdf', `${i}.pdf`, 7 * KB)
    const { bytes: taken, limit } = await cache.cacheUsage()
    // the older pages stay, though the cards were made before them or after
    expect(taken.pdf).toBeGreaterThan(28 * KB)
    expect(taken.pdf + taken.cards).toBeLessThanOrEqual(limit!)
    for (let i = 0; i < 9; i++) await fill(cache, 'typeset', `more ${i}.yoloboard`, 10 * KB)
    expect((await cache.cacheUsage()).bytes.pdf).toBe(taken.pdf)
  })

  it('keeps as much as fits of a board that is larger by itself', async () => {
    const { open } = await disk()
    const { cache } = open()
    await cache.setCacheLimit(50 * KB)
    for (let i = 0; i < 8; i++) cache.cachePicture('typeset', 'big.yoloboard', 0, `cards-${i}`, bytes(10 * KB), page('', null))
    await settle()
    // from the first on, as they are read
    expect(await keysOf(cache, 'typeset', 'big.yoloboard', 0)).toEqual(['cards-0', 'cards-1', 'cards-2', 'cards-3'])
    expect(totalOf(await cache.cacheUsage())).toBeLessThanOrEqual(50 * KB)
  })

  it('is remembered, and may be none', async () => {
    const { open } = await disk()
    const { cache } = open()
    expect((await cache.cacheUsage()).limit).toBe(1024 * 1024 * 1024)
    await cache.setCacheLimit(null)
    await cache.dispose()
    expect((await open().cache.cacheUsage()).limit).toBeNull()
  })
})

describe('images on the web', () => {
  const URL = 'https://a.b/i'

  it('are fetched once shown, once for all, and not again when they cannot be', async () => {
    const { open } = await disk()
    const { cache, told, fetchImage } = open()
    cache.webImageShown(URL, 640, 480)
    cache.webImageShown(URL, 640, 480)
    await settle()
    expect(fetchImage).toHaveBeenCalledTimes(1)
    expect(await cache.cachedWebImages()).toEqual([[URL, { w: 640, h: 480, bytes: 3 }]])
    expect(await cache.cachedWebImage(URL)).toEqual(bytes(3))
    const changes = told.filter(({ topic }) => topic === 'whiteboard/web-images').map(({ payload }) => payload)
    expect(changes).toEqual([{ images: [[URL, { w: 640, h: 480, bytes: 0 }]] }, { images: [[URL, { w: 640, h: 480, bytes: 3 }]] }])

    fetchImage.mockResolvedValueOnce({ contentType: 'text/html', body: bytes(4) })
    cache.webImageShown('https://a.b/page', 1, 1)
    fetchImage.mockRejectedValueOnce(new Error('offline'))
    cache.webImageShown('https://a.b/gone', 1, 1)
    await settle()
    expect(await cache.cachedWebImage('https://a.b/page')).toBeNull()
    expect(await cache.cachedWebImage('https://a.b/gone')).toBeNull()
  })

  it('are read from an index without times, and count as the oldest', async () => {
    const first = await disk()
    const { cache } = first.open()
    cache.webImageShown(URL, 4, 2)
    await settle()
    await cache.dispose()
    await first.root.fs.write(`${FOLDER}/remote-images/index.json`, new TextEncoder().encode(JSON.stringify({ [URL]: [4, 2, 3] })))
    const { cache: later } = first.open()
    expect(await later.cachedWebImages()).toEqual([[URL, { w: 4, h: 2, bytes: 3 }]])
  })
})

describe('clearing', () => {
  it('removes everything made, and neither the views, the limit nor the sizes of images', async () => {
    const { open, paths } = await disk({ [`${FOLDER}/board-cameras.json`]: '{"a":1}', [`${FOLDER}/minimap.json`]: '{}' })
    const { cache, told } = open()
    await cache.setCacheLimit(200 * 1024 * 1024)
    cache.cachePicture('pdf', 'a.pdf', 1, '1', bytes(10), page())
    cache.cachePicture('typeset', 'a.yoloboard', 0, 'cards-0', bytes(10), page('', null))
    cache.webImageShown('https://a.b/i', 4, 2)
    await settle()
    expect(totalOf(await cache.cacheUsage())).toBeGreaterThan(20)
    // one on its way as it is cleared
    cache.cachePicture('pdf', 'a.pdf', 1, '2', bytes(10), page())
    expect(totalOf(await cache.clearCache())).toBe(0)
    await settle()
    expect(await paths()).toEqual(['board-cameras.json', 'limit.json', 'minimap.json', 'remote-images/index.json'])
    expect(told.findLast(({ topic }) => topic === 'whiteboard/web-images')!.payload).toEqual({
      images: [['https://a.b/i', { w: 4, h: 2, bytes: 0 }]],
      cleared: true,
    })
    // and is filled again
    cache.cachePicture('pdf', 'a.pdf', 1, '1', bytes(10), page())
    await settle()
    expect(await keysOf(cache, 'pdf', 'a.pdf')).toEqual(['1'])
  })

  it('counts what is on the disk, whoever removed it', async () => {
    const { open, root } = await disk()
    const { cache } = open()
    cache.cachePicture('pdf', 'a.pdf', 1, '1', bytes(10), page())
    await settle()
    await root.fs.remove(`${FOLDER}/pdf-thumbnails`)
    expect(totalOf(await cache.cacheUsage())).toBe(0)
    expect(await keysOf(cache, 'pdf', 'a.pdf')).toEqual([])
  })
})
