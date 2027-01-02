import { basename, resolve } from 'node:path'
import type { Context } from '@topos/cordis'
import { AgentTools, metadataAgentTools } from './agent-tools.ts'
import { Net, type NetConfig } from './net.ts'
import { NodeFileSystem } from './node-fs.ts'
import { RpcServer } from './rpc-server.ts'
import { HostServer, type HostServerConfig } from './server.ts'
import { HostLinkResolver } from './links.ts'
import { AgentEdits } from './agent-edits.ts'
import { fsRemote, linksRemote, metadataRemote, pendingEditsRemote, vaultInfoRemote, vaultRemote } from './remote-services.ts'
import { MetadataIndex, type MetadataIndexConfig } from './metadata.ts'
import { HostPlugins, type HostPlugin } from './plugins.ts'
import { VaultOperations } from './vault-ops.ts'

export * from '../shared/index.ts'
export { AgentTools, type AgentTool, type AgentToolEdit, type AgentToolKind, type AgentToolResult } from './agent-tools.ts'
export { NodeFileSystem, type NodeFileSystemConfig } from './node-fs.ts'
export { Net, type NetConfig } from './net.ts'
export { RpcServer } from './rpc-server.ts'
export { HostServer, type HostServerConfig } from './server.ts'
export { HostLinkResolver } from './links.ts'
export { AgentEdits } from './agent-edits.ts'
export { fsRemote, linksRemote, metadataRemote, vaultInfoRemote, vaultRemote } from './remote-services.ts'
export { MetadataIndex, type MetadataExtractor, type MetadataIndexConfig } from './metadata.ts'
export { HostPlugins, type HostPlugin } from './plugins.ts'
export { VaultOperations, type VaultOperationsApi } from './vault-ops.ts'

export interface CoreHostConfig extends HostServerConfig {
  /** Absolute path of the vault directory. */
  vault: string
  metadata?: MetadataIndexConfig
  net?: NetConfig
  /** What can be switched off in the settings, loaded while it is on. */
  plugins?: readonly HostPlugin[]
}

/** Every core host plugin, in one call: file system, link resolution, RPC and the HTTP server. */
export function coreHost(ctx: Context, config: CoreHostConfig) {
  ctx.use(NodeFileSystem, { root: config.vault })
  ctx.use(Net, config.net ?? {})
  ctx.use(RpcServer)
  ctx.use(MetadataIndex, config.metadata ?? {})
  ctx.use(HostLinkResolver)
  ctx.use(AgentTools)
  ctx.use(AgentEdits)
  ctx.use(metadataAgentTools)
  ctx.use(VaultOperations)
  ctx.use(fsRemote)
  ctx.use(linksRemote)
  ctx.use(metadataRemote)
  ctx.use(pendingEditsRemote)
  ctx.use(vaultRemote)
  ctx.use(vaultInfoRemote, { name: basename(resolve(config.vault)) })
  // before anyone can call: a call waits for the plugin that answers it
  ctx.use(HostPlugins, { catalog: config.plugins ?? [] })
  ctx.use(HostServer, config)
}
