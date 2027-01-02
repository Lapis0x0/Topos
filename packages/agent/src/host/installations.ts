import type { CliRuntimeId } from '../core/cli-runtime/types.ts'
import type { CliInstallation } from '../shared/remote.ts'
import { findAntigravityExecutable } from './cli-runtime/antigravity/resolve-command.ts'
import { resolveClaudeProcessSupport } from './cli-runtime/claude/process.ts'
import { findCodebuddyExecutable } from './cli-runtime/codebuddy/resolve-command.ts'
import { findCodexExecutable } from './cli-runtime/codex/launch.ts'
import { resolveConfiguredExecutable, resolveUserHome } from './cli-runtime/executable-lookup.ts'
import { findGrokExecutable } from './cli-runtime/grok/resolve-command.ts'
import { findHermesExecutable } from './cli-runtime/hermes/resolve-command.ts'
import { loadLoginShellEnvironment } from './cli-runtime/login-shell-env.ts'
import { findOpencodeExecutable } from './cli-runtime/opencode/resolve-command.ts'
import { findPiExecutable } from './cli-runtime/pi/resolve-command.ts'

type Find = (env: NodeJS.ProcessEnv, platform: NodeJS.Platform) => Promise<string | null | undefined>

/** The programs; the agent that comes with Topos is none. */
const FIND: Record<Exclude<CliRuntimeId, 'topos'>, Find> = {
  'claude-code': (env, platform) =>
    resolveClaudeProcessSupport({ loadEnvironment: () => Promise.resolve(env), platform }).then(
      ({ cliPath }) => cliPath,
      () => null,
    ),
  codex: findCodexExecutable,
  hermes: findHermesExecutable,
  pi: (env, platform) => findPiExecutable(env, platform, 'pi'),
  omp: (env, platform) => findPiExecutable(env, platform, 'omp'),
  grok: findGrokExecutable,
  codebuddy: findCodebuddyExecutable,
  antigravity: findAntigravityExecutable,
  opencode: findOpencodeExecutable,
}

/** Look for every CLI, as starting one would. */
export async function findInstallations(overrideOf: (runtimeId: CliRuntimeId) => string | undefined): Promise<CliInstallation[]> {
  const env = (await loadLoginShellEnvironment()) as NodeJS.ProcessEnv
  const { platform } = process
  const home = resolveUserHome(env, platform)
  return Promise.all(
    (Object.keys(FIND) as (keyof typeof FIND)[]).map(async (runtimeId) => {
      const override = overrideOf(runtimeId)
      const configured = override && (await resolveConfiguredExecutable(override, home, platform))
      return {
        runtimeId,
        path: configured || ((await FIND[runtimeId](env, platform)) ?? null),
        override: override ?? null,
        overrideMissing: !!override && !configured,
      }
    }),
  )
}
