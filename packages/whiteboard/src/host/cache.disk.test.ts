import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { Context } from '@topos/cordis'
import { RemoteClient } from '@topos/core/client'
import { coreHost } from '@topos/core/host'
import { whiteboardRemote } from './index.ts'

/** As the app has it: over the connection, onto a real disk and back. What Node reads and receives are parts of larger buffers. */

let vault: string
beforeEach(async () => void (vault = await mkdtemp(join(tmpdir(), 'topos-board-cache-'))))
afterEach(() => rm(vault, { recursive: true, force: true }))

async function start() {
  const host = new Context()
  const hosting = host.use(coreHost, { vault, port: 0, token: 't' })
  await hosting
  const remote = host.use(whiteboardRemote)
  await remote
  await expect.poll(() => host.get('server', false)?.port ?? 0).toBeGreaterThan(0)
  const client = new Context()
  const connected = client.use(RemoteClient, { url: host.server.url, token: 't' })
  await connected
  return {
    cache: client.remote.service('whiteboard'),
    stop: async () => {
      await connected.dispose()
      await remote.dispose()
      await hosting.dispose()
    },
  }
}

it('a picture comes back from the disk byte for byte after a restart', async () => {
  const picture = (length: number) => new Uint8Array(length).map((_, i) => (i * 31 + length) & 0xff)
  const about = { width: 4, height: 2, stamp: 's', meta: null }
  // small ones share a buffer with others
  const sizes = [1, 100, 3000, 70_000]
  const first = await start()
  for (const size of sizes) await first.cache.cachePicture('image', 'a.png', 1, `${size}`, picture(size), about)
  await first.stop()

  const later = await start()
  try {
    expect((await later.cache.cachedPictures('image', 'a.png', 1)).map(([key]) => key).sort()).toEqual(sizes.map(String).sort())
    for (const size of sizes) {
      const back = await later.cache.cachedPicture('image', 'a.png', 1, `${size}`)
      expect(Buffer.from(back!).equals(Buffer.from(picture(size))), `${size} bytes`).toBe(true)
    }
  } finally {
    await later.stop()
  }
})
