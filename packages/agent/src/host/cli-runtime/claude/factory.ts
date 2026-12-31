import type { CliRuntimeFactory, CliRuntimeFactoryDeps } from '../../../core/cli-runtime/types.ts'

import type { ClaudeCliRuntimeOptions } from './ClaudeCliRuntime.ts'

export type ClaudeRuntimeOptions = Omit<ClaudeCliRuntimeOptions, 'vaultPath'>

export type ClaudeRuntimeFactoryDeps = CliRuntimeFactoryDeps &
  Readonly<{
    getClaudeRuntimeOptions?: () => ClaudeRuntimeOptions
  }>

/**
 * Builds the Claude Code runtime factory. Falls back to auto-detecting the
 * CLI binary (device-local path override, then PATH probing inside
 * `ClaudeCliRuntime`) when the caller does not supply its own options.
 */
export const createClaudeRuntimeFactory = async (deps: ClaudeRuntimeFactoryDeps): Promise<CliRuntimeFactory> => {
  const { ClaudeCliRuntime } = await import('./ClaudeCliRuntime.ts')

  const getClaudeRuntimeOptions =
    deps.getClaudeRuntimeOptions ??
    ((): ClaudeRuntimeOptions => ({
      getConfiguredCliPath: () => deps.host.getCliPath('claude-code'),
    }))

  return {
    create: (createDeps) =>
      new ClaudeCliRuntime({
        ...getClaudeRuntimeOptions(),
        vaultPath: createDeps.vaultPath,
        host: createDeps.host,
      }),
  }
}
