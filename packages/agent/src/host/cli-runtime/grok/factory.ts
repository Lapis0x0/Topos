import { loadLoginShellEnvironment } from '../login-shell-env.ts'
import type { CliRuntimeFactory, CliRuntimeFactoryDeps } from '../../../core/cli-runtime/types.ts'

import { grokAgentProfile } from './profile.ts'
import { resolveGrokCommand } from './resolve-command.ts'

export type GrokRuntimeFactoryDeps = CliRuntimeFactoryDeps

const HOST_KEY = 'default'
const NOT_FOUND_MESSAGE =
  'Grok CLI was not found on this device. Install Grok Build (https://docs.x.ai/build), or set a custom CLI path in Settings → Agent, then retry.'

/** Build a subscription-backed Grok runtime over the official CLI's ACP server. */
export const createGrokRuntimeFactory = async (deps: GrokRuntimeFactoryDeps): Promise<CliRuntimeFactory> => {
  const { AcpCliRuntime } = await import('../acp/AcpCliRuntime.ts')
  const { AcpHostPool } = await import('../acp/host.ts')

  const resolveProcessOptions = async () => {
    const env = (await loadLoginShellEnvironment()) as NodeJS.ProcessEnv
    const cliPathOverride = deps.host.getCliPath('grok')
    const resolved = await resolveGrokCommand(env, process.platform, cliPathOverride)
    if (!resolved) throw new Error(NOT_FOUND_MESSAGE)
    return {
      command: resolved.command,
      args: resolved.args,
      cwd: deps.vaultPath,
      // This runtime is subscription-only. Explicitly shadow ambient API-key
      // variables so the child process cannot switch to separately billed API
      // authentication behind the user's cached-token selection.
      env: { XAI_API_KEY: '', GROK_API_KEY: '' },
    }
  }

  const hostPool = new AcpHostPool(() => ({
    runtimeId: 'grok',
    clientName: 'topos',
    resolveProcessOptions,
    selectAuthMethod: grokAgentProfile.selectAuthMethod,
  }))

  return {
    create: (createDeps) => {
      let hostPromise: ReturnType<typeof hostPool.acquire> | null = null
      let acquired = false
      return new AcpCliRuntime('grok', {
        cwd: createDeps.vaultPath,
        host: createDeps.host,
        resolveHost: () => {
          if (!hostPromise) {
            acquired = true
            hostPromise = hostPool.acquire(HOST_KEY)
          }
          return hostPromise
        },
        releaseHost: () => {
          if (!acquired) return
          acquired = false
          hostPromise = null
          hostPool.release(HOST_KEY)
        },
      })
    },
    dispose: () => hostPool.dispose(),
  }
}
