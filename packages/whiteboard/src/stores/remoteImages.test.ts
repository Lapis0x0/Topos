import { describe, expect, test, vi } from 'vitest'
import type { BoardCacheEvents, RemoteBoardCache, WebImage } from '../shared/cache.ts'
import { RemoteImages, remoteImageKey } from './remoteImages.ts'

const URL = 'https://a.b/i'

async function images(kept: [string, WebImage][] = []) {
  let tell: (change: BoardCacheEvents['whiteboard/web-images']) => void = () => {}
  const webImageShown = vi.fn(async () => {})
  const cachedWebImage = vi.fn(async () => new Uint8Array([7, 7, 7]))
  const cache = { cachedWebImages: async () => kept, cachedWebImage, webImageShown } as unknown as RemoteBoardCache
  const images = new RemoteImages(
    {
      cache,
      onWebImages: (listener) => {
        tell = listener
        return () => {}
      },
    },
    () => undefined,
  )
  images.load()
  // while what is kept is still being read
  tell({ images: [['https://a.b/early', { w: 1, h: 1, bytes: 1 }]] })
  await new Promise((done) => setTimeout(done))
  const heard: string[] = []
  images.subscribe((key) => heard.push(key))
  return { images, heard, webImageShown, tell: (change: Parameters<typeof tell>[0]) => tell(change) }
}

describe('RemoteImages', () => {
  test('an image is kept by its address without a fragment', () => {
    expect(remoteImageKey('https://a.b/640?x=1#imgIndex=0')).toBe('https://a.b/640?x=1')
  })

  test('an image the browser showed: its size at once, its bytes once the host has them', async () => {
    const { images: known, heard, webImageShown, tell } = await images()
    expect(known.get('https://a.b/early')).toEqual({ w: 1, h: 1 })
    expect(known.get(URL)).toBeNull()
    known.shown(`${URL}#x`, { w: 640, h: 480 })
    known.shown(URL, { w: 640, h: 480 })
    expect(known.get(URL)).toEqual({ w: 640, h: 480 })
    expect(known.kept(URL)).toBe(false)
    await expect(known.bytes(URL)).rejects.toThrow()
    expect(webImageShown.mock.calls).toEqual([[URL, 640, 480]])
    const before = known.revision
    tell({ images: [[URL, { w: 640, h: 480, bytes: 3 }]] })
    expect(known.revision).toBeGreaterThan(before)
    expect([...new Uint8Array(await known.bytes(URL))]).toEqual([7, 7, 7])
    expect(heard).toEqual([URL, URL])
  })

  test('one let go of stays with the browser; after clearing it is asked for again', async () => {
    const { images: known, webImageShown, tell } = await images([[URL, { w: 4, h: 2, bytes: 3 }]])
    expect(known.kept(URL)).toBe(true)
    known.shown(URL, { w: 4, h: 2 })
    tell({ images: [[URL, { w: 4, h: 2, bytes: 0 }]] })
    known.shown(URL, { w: 4, h: 2 })
    expect(webImageShown).toHaveBeenCalledTimes(1)
    tell({ images: [], cleared: true })
    known.shown(URL, { w: 4, h: 2 })
    expect(webImageShown).toHaveBeenCalledTimes(2)
    expect(known.get(URL)).toEqual({ w: 4, h: 2 })
  })
})
