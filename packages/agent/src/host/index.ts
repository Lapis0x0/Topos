import type { Context } from '@topos/cordis'
import type { RecordedEdit } from '../core/cli-runtime/cli-host.ts'
import type { AgentEvents, AgentRemoteApi } from '../shared/remote.ts'

declare module '@topos/cordis' {
  interface Events {
    /** An agent changed a file, and the disk bears it out. */
    'agent/edited'(edit: RecordedEdit): void
  }
}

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
}

/**
 * The CLIs and the conversations with them (`agent` of `ctx.rpc`). The code
 * that runs them loads with the first call, so a vault nobody chats in does
 * not wait for it.
 */
export function agentHost(ctx: Context, config: AgentHostConfig) {
  let service: Promise<{ api: AgentRemoteApi; dispose(): Promise<void> }> | null = null
  const load = () => (service ??= import('./agent-service.ts').then(({ createAgentService }) => createAgentService(ctx, config.vault)))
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
agentHost.inject = ['rpc', 'fs', 'agentTools']
