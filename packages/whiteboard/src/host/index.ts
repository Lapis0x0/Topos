import type { Context } from '@topos/cordis'
import type { BoardCacheApi, BoardCacheEvents } from '../shared/cache.ts'
import { createPrivateScope } from '../shared/storage.ts'
import { boardAgentTools } from './board-tools.ts'
import { BoardCache } from './cache.ts'
import { fetchWebImage } from './web-images.ts'

declare module '@topos/core/host' {
  interface RemoteServices {
    whiteboard: BoardCacheApi
  }
  interface RemoteEvents {
    'whiteboard/cache': BoardCacheEvents['whiteboard/cache']
    'whiteboard/web-images': BoardCacheEvents['whiteboard/web-images']
  }
}

/** Where the whiteboard keeps what stays on this device. */
const DEVICE_FOLDER = '.topos/cache/whiteboard'

/** What clients ask of the host (`BoardCacheApi`). */
export function whiteboardRemote(ctx: Context) {
  const cache = new BoardCache({
    storage: createPrivateScope(ctx, DEVICE_FOLDER),
    sizes: async (folder) =>
      (await ctx.fs.list(`${DEVICE_FOLDER}/${folder}`))
        .filter(({ kind }) => kind === 'file')
        .map(({ path, size }) => [path.slice(DEVICE_FOLDER.length + 1), size]),
    fetchImage: fetchWebImage,
    tell: (topic, payload) => ctx.rpc.publish(topic, payload as never),
    reportError: (stage, error) => ctx.logger('whiteboard').error('%s failed: %s', stage, error),
  })
  ctx.effect(() => () => cache.dispose(), 'whiteboard.cache')
  // after that one, to be undone before it: nothing is asked of a cache that is closed
  ctx.rpc.expose('whiteboard', {
    cachedPictures: (...args) => cache.cachedPictures(...args),
    cachedPicture: (...args) => cache.cachedPicture(...args),
    cachePicture: (...args) => cache.cachePicture(...args),
    dropCachedPicture: (...args) => cache.dropCachedPicture(...args),
    keepCachedPictures: (...args) => cache.keepCachedPictures(...args),
    cachedWebImages: () => cache.cachedWebImages(),
    cachedWebImage: (key) => cache.cachedWebImage(key),
    webImageShown: (...args) => cache.webImageShown(...args),
    cacheUsage: () => cache.cacheUsage(),
    setCacheLimit: (limit) => cache.setCacheLimit(limit),
    clearCache: () => cache.clearCache(),
  })
}
whiteboardRemote.inject = ['rpc', 'fs']

/**
 * The whiteboard's host side, for while it is switched on. `whiteboardMetadata`
 * is not in it: boards follow the files they show even while nothing opens them.
 */
export function whiteboardHost(ctx: Context) {
  ctx.use(whiteboardRemote)
  ctx.use(boardAgentTools)
}
