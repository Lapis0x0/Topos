import type { Context } from '@topos/cordis'
import type { WhiteboardRemoteApi } from '../shared/remote.ts'
import { boardAgentTools } from './board-tools.ts'
import { fetchWebImage } from './web-images.ts'

declare module '@topos/core/host' {
  interface RemoteServices {
    whiteboard: WhiteboardRemoteApi
  }
}

/** What clients ask of the host (`WhiteboardRemoteApi`). */
export function whiteboardRemote(ctx: Context) {
  ctx.rpc.expose('whiteboard', { webImage: (url) => fetchWebImage(url) })
}
whiteboardRemote.inject = ['rpc']

/**
 * The whiteboard's host side, for while it is switched on. `whiteboardMetadata`
 * is not in it: boards follow the files they show even while nothing opens them.
 */
export function whiteboardHost(ctx: Context) {
  ctx.use(whiteboardRemote)
  ctx.use(boardAgentTools)
}
