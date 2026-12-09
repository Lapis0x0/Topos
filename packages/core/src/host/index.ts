import type { Context } from '@topos/cordis'
import { NodeFileSystem } from './node-fs.ts'
import { RpcServer } from './rpc-server.ts'
import { HostServer, type HostServerConfig } from './server.ts'
import { HostLinkResolver } from './links.ts'
import { fsRemote, linksRemote } from './remote-services.ts'

export * from '../shared/index.ts'
export { NodeFileSystem, type NodeFileSystemConfig } from './node-fs.ts'
export { RpcServer } from './rpc-server.ts'
export { HostServer, type HostServerConfig } from './server.ts'
export { HostLinkResolver } from './links.ts'
export { fsRemote, linksRemote } from './remote-services.ts'

export interface CoreHostConfig extends HostServerConfig {
  /** Absolute path of the vault directory. */
  vault: string
}

/** Every core host plugin, in one call: file system, link resolution, RPC and the HTTP server. */
export function coreHost(ctx: Context, config: CoreHostConfig) {
  ctx.use(NodeFileSystem, { root: config.vault })
  ctx.use(RpcServer)
  ctx.use(HostLinkResolver)
  ctx.use(fsRemote)
  ctx.use(linksRemote)
  ctx.use(HostServer, config)
}
