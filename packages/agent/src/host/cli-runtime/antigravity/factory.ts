import { loadLoginShellEnvironment } from '../login-shell-env.ts'
import type { CliRuntimeFactory, CliRuntimeFactoryDeps } from '../../../core/cli-runtime/types.ts'

import { antigravityAgentProfile } from './profile.ts'
import { resolveAntigravityCommand } from './resolve-command.ts'

export type AntigravityRuntimeFactoryDeps = CliRuntimeFactoryDeps

const HOST_KEY = 'default'
const NOT_FOUND_MESSAGE =
  'The Antigravity CLI (agy) was not found on this device. Install it from antigravity.google, or set a custom CLI path in Settings → Agent, then retry.'

/**
 * Builds the Antigravity runtime over the CLI's own ACP server.
 *
 * Every conversation shares one pooled subprocess, as with CodeBuddy: ACP
 * multiplexes sessions over a single connection, and the pool reclaims the
 * process once no conversation still binds it.
 *
 * Command resolution re-runs on every host respawn, so installing the CLI or
 * setting a path override after startup takes effect on the next attempt
 * without restarting Obsidian.
 */
export const createAntigravityRuntimeFactory = async (deps: AntigravityRuntimeFactoryDeps): Promise<CliRuntimeFactory> => {
  const { AcpCliRuntime } = await import('../acp/AcpCliRuntime.ts')
  const { AcpHostPool } = await import('../acp/host.ts')

  const resolveProcessOptions = async () => {
    const env = (await loadLoginShellEnvironment()) as NodeJS.ProcessEnv
    const cliPathOverride = deps.host.getCliPath('antigravity')
    const resolved = await resolveAntigravityCommand(env, process.platform, cliPathOverride)
    if (!resolved) throw new Error(NOT_FOUND_MESSAGE)
    return {
      command: resolved.command,
      args: resolved.args,
      cwd: deps.vaultPath,
    }
  }

  const hostPool = new AcpHostPool(() => ({
    runtimeId: 'antigravity',
    clientName: 'topos',
    resolveProcessOptions,
  }))

  return {
    create: (createDeps) => {
      let hostPromise: ReturnType<typeof hostPool.acquire> | null = null
      let acquired = false
      return new AcpCliRuntime('antigravity', {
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
        profile: antigravityAgentProfile,
      })
    },
    dispose: () => hostPool.dispose(),
  }
}
