import type { Context } from '@topos/cordis'
import type { AgentEvents, AgentRemoteApi } from '../shared/remote.ts'

declare module '@topos/core/host' {
  interface RemoteServices {
    agent: AgentRemoteApi
  }
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type -- merged into the interface core declares
  interface RemoteEvents extends AgentEvents {}
}

export interface AgentHostConfig {
  /** The vault's folder, absolute: where the CLIs run. */
  vault: string
  /** The folder for what stays on this machine, absolute: keys and the programs of MCP servers. */
  data: string
}

/**
 * The CLIs and the conversations with them (`agent` of `ctx.rpc`). The code
 * that runs them loads with the first call, so a vault nobody chats in does
 * not wait for it.
 */
export function agentHost(ctx: Context, config: AgentHostConfig) {
  let service: Promise<{ api: AgentRemoteApi; dispose(): Promise<void> }> | null = null
  const load = () => (service ??= import('./agent-service.ts').then(({ createAgentService }) => createAgentService(ctx, config)))
  const api = new Proxy({} as AgentRemoteApi, {
    get:
      (_, method: keyof AgentRemoteApi) =>
      async (...args: unknown[]) => {
        // asked as soon as a page opens; nothing runs before the CLIs' code is there
        if (method === 'runs' && !service) return []
        const { api } = await load()
        return (api[method] as (...args: unknown[]) => Promise<unknown>)(...args)
      },
  })
  ctx.rpc.expose('agent', api)
  ctx.effect(() => async () => {
    await (await service)?.dispose()
  })
}
agentHost.inject = ['rpc', 'fs', 'agentTools', 'agentEdits', 'metadata', 'models']
