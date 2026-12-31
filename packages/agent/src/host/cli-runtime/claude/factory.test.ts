import { describe, it, expect, beforeEach, vi } from 'vitest'

import type { CliHost } from '../../../core/cli-runtime/cli-host.ts'
import { createClaudeRuntimeFactory } from './factory.ts'

const ClaudeCliRuntimeMock = vi.fn(function ClaudeCliRuntimeMock(this: unknown, options: unknown) {
  Object.assign(this as object, { options, runtimeId: 'claude-code' })
})

vi.mock('./ClaudeCliRuntime.ts', () => ({
  get ClaudeCliRuntime() {
    return ClaudeCliRuntimeMock
  },
}))

const getCliPath = vi.fn(() => '/configured/claude')
const host = { vaultPath: '/vault', getCliPath } as unknown as CliHost

describe('createClaudeRuntimeFactory', () => {
  beforeEach(() => {
    ClaudeCliRuntimeMock.mockClear()
    getCliPath.mockClear()
  })

  it('falls back to the device-local CLI path override when no options are supplied', async () => {
    const factory = await createClaudeRuntimeFactory({
      host,
      vaultPath: '/vault',
    })

    const runtime = factory.create({ host, vaultPath: '/vault/current' })

    expect(ClaudeCliRuntimeMock).toHaveBeenCalledTimes(1)
    const [options] = ClaudeCliRuntimeMock.mock.calls[0] as [{ vaultPath: string; getConfiguredCliPath: () => string | undefined }]
    expect(options.vaultPath).toBe('/vault/current')
    expect(options.getConfiguredCliPath()).toBe('/configured/claude')
    expect(getCliPath).toHaveBeenCalledWith('claude-code')
    expect(runtime).toBeDefined()
  })

  it('uses the caller-supplied options verbatim, merged with the create-time vault path and host', async () => {
    const getConfiguredCliPath = () => '/bin/claude'
    const getClaudeRuntimeOptions = vi.fn(() => ({ getConfiguredCliPath }))
    const factory = await createClaudeRuntimeFactory({
      host,
      vaultPath: '/vault',
      getClaudeRuntimeOptions,
    })

    factory.create({ host, vaultPath: '/vault/current' })

    expect(getClaudeRuntimeOptions).toHaveBeenCalledTimes(1)
    expect(ClaudeCliRuntimeMock).toHaveBeenCalledWith({
      getConfiguredCliPath,
      vaultPath: '/vault/current',
      host,
    })
    expect(getCliPath).not.toHaveBeenCalled()
  })

  it('re-reads the options getter on every create call', async () => {
    let callCount = 0
    const getClaudeRuntimeOptions = vi.fn(() => {
      callCount += 1
      return { getConfiguredCliPath: () => `/bin/claude-${callCount}` }
    })
    const factory = await createClaudeRuntimeFactory({
      host,
      vaultPath: '/vault',
      getClaudeRuntimeOptions,
    })

    factory.create({ host, vaultPath: '/vault' })
    factory.create({ host, vaultPath: '/vault' })

    expect(getClaudeRuntimeOptions).toHaveBeenCalledTimes(2)
  })

  it('has no warm or dispose hook — Claude Code owns no shared infrastructure', async () => {
    const factory = await createClaudeRuntimeFactory({
      host,
      vaultPath: '/vault',
    })

    expect(factory.warm).toBeUndefined()
    expect(factory.dispose).toBeUndefined()
  })
})
