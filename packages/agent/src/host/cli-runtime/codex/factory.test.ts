import { describe, it, expect, beforeEach, vi, type Mock } from 'vitest'

import { loadLoginShellEnvironment } from '../login-shell-env.ts'

import type { CliHost } from '../../../core/cli-runtime/cli-host.ts'
import { createCodexRuntimeFactory } from './factory.ts'
import { resolveCodexLaunch } from './launch.ts'

vi.mock('../login-shell-env.ts', () => ({
  loadLoginShellEnvironment: vi.fn(async () => ({ PATH: '/usr/bin' })),
}))

let launchCallCount = 0
vi.mock('./launch.ts', () => ({
  resolveCodexLaunch: vi.fn(async () => {
    launchCallCount += 1
    return {
      command: `/bin/codex-${launchCallCount}`,
      runtimeCwd: `/resolved/cwd-${launchCallCount}`,
      spawnCwd: `/resolved/spawn-${launchCallCount}`,
      mapRuntimePathToHost: undefined,
    }
  }),
}))

type HostPoolInstance = {
  options: unknown
  acquire: Mock
  warm: Mock
  dispose: Mock
}
const hostPoolInstances: HostPoolInstance[] = []
const CodexAppServerHostPoolMock = vi.fn(function (this: HostPoolInstance, options: unknown) {
  this.options = options
  this.acquire = vi.fn(async () => ({}))
  this.warm = vi.fn(async () => undefined)
  this.dispose = vi.fn(async () => undefined)
  hostPoolInstances.push(this)
})
vi.mock('./host.ts', () => ({
  get CodexAppServerHostPool() {
    return CodexAppServerHostPoolMock
  },
}))

const CodexCliRuntimeMock = vi.fn(function (this: { options: unknown; runtimeId: string }, options: unknown) {
  this.options = options
  this.runtimeId = 'codex'
})
vi.mock('./runtime.ts', () => ({
  get CodexCliRuntime() {
    return CodexCliRuntimeMock
  },
}))

const mockedLoadLoginShellEnvironment = vi.mocked(loadLoginShellEnvironment)
const mockedResolveCodexLaunch = vi.mocked(resolveCodexLaunch)

const getCliPath = vi.fn(() => '/configured/codex')
const host = { vaultPath: '/vault', getCliPath } as unknown as CliHost

describe('createCodexRuntimeFactory', () => {
  beforeEach(() => {
    launchCallCount = 0
    hostPoolInstances.length = 0
    CodexAppServerHostPoolMock.mockClear()
    CodexCliRuntimeMock.mockClear()
    getCliPath.mockClear()
    mockedLoadLoginShellEnvironment.mockClear()
    mockedResolveCodexLaunch.mockClear()
  })

  it('auto-detects the launch command via the login-shell PATH when no options are supplied', async () => {
    const factory = await createCodexRuntimeFactory({
      host,
      vaultPath: '/vault',
    })

    expect(mockedLoadLoginShellEnvironment).toHaveBeenCalledTimes(1)
    expect(getCliPath).toHaveBeenCalledWith('codex')
    expect(mockedResolveCodexLaunch).toHaveBeenCalledWith('/vault', { PATH: '/usr/bin' }, process.platform, '/configured/codex')
    // The host pool is constructed once, up front, from the resolved launch.
    expect(hostPoolInstances).toHaveLength(1)
    expect(hostPoolInstances[0]?.options).toMatchObject({
      command: '/bin/codex-1',
      cwd: '/resolved/cwd-1',
      spawnCwd: '/resolved/spawn-1',
    })

    const runtime = factory.create({ host, vaultPath: '/vault/current' })
    expect(CodexCliRuntimeMock).toHaveBeenCalledWith(
      expect.objectContaining({
        command: '/bin/codex-1',
        // Resolved cwd wins over the create-time vault path.
        cwd: '/resolved/cwd-1',
        resolveHost: hostPoolInstances[0]?.acquire,
      }),
    )
    expect(runtime).toBeDefined()
  })

  it('uses caller-supplied options verbatim, falling back to the create-time vault path for cwd', async () => {
    const getCodexRuntimeOptions = vi.fn(() => ({ command: '/bin/codex' }))
    const factory = await createCodexRuntimeFactory({
      host,
      vaultPath: '/vault',
      getCodexRuntimeOptions,
    })

    expect(mockedResolveCodexLaunch).not.toHaveBeenCalled()
    expect(hostPoolInstances[0]?.options).toMatchObject({
      command: '/bin/codex',
      cwd: '/vault',
    })

    factory.create({ host, vaultPath: '/vault/current' })
    expect(CodexCliRuntimeMock).toHaveBeenCalledWith(
      expect.objectContaining({
        command: '/bin/codex',
        cwd: '/vault/current',
      }),
    )
  })

  it('keeps an explicit cwd from caller-supplied options over the create-time vault path', async () => {
    const getCodexRuntimeOptions = vi.fn(() => ({
      command: '/bin/codex',
      cwd: '/explicit/cwd',
    }))
    const factory = await createCodexRuntimeFactory({
      host,
      vaultPath: '/vault',
      getCodexRuntimeOptions,
    })

    factory.create({ host, vaultPath: '/vault/current' })
    expect(CodexCliRuntimeMock).toHaveBeenCalledWith(expect.objectContaining({ cwd: '/explicit/cwd' }))
  })

  it('delegates warm() and dispose() to the shared host pool', async () => {
    const factory = await createCodexRuntimeFactory({
      host,
      vaultPath: '/vault',
    })
    const pool = hostPoolInstances[0]

    await factory.warm?.()
    expect(pool?.warm).toHaveBeenCalledTimes(1)

    await factory.dispose?.()
    expect(pool?.dispose).toHaveBeenCalledTimes(1)
  })

  it('re-resolves the launch on every host respawn via resolveProcessOptions', async () => {
    await createCodexRuntimeFactory({ host, vaultPath: '/vault' })

    const resolveProcessOptions = (
      hostPoolInstances[0]?.options as {
        resolveProcessOptions?: () => Promise<unknown>
      }
    ).resolveProcessOptions
    expect(resolveProcessOptions).toBeInstanceOf(Function)

    await expect(resolveProcessOptions?.()).resolves.toMatchObject({
      command: '/bin/codex-2',
      cwd: '/resolved/cwd-2',
    })
    expect(mockedResolveCodexLaunch).toHaveBeenCalledTimes(2)
  })

  it('has no resolveProcessOptions hook when the caller supplies its own options', async () => {
    await createCodexRuntimeFactory({
      host,
      vaultPath: '/vault',
      getCodexRuntimeOptions: () => ({ command: '/bin/codex' }),
    })

    expect(
      (
        hostPoolInstances[0]?.options as {
          resolveProcessOptions?: () => Promise<unknown>
        }
      ).resolveProcessOptions,
    ).toBeUndefined()
  })
})
