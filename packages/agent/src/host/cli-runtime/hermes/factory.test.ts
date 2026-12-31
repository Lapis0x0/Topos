import { describe, it, expect, beforeEach, vi, type Mock } from 'vitest'

import { loadLoginShellEnvironment } from '../login-shell-env.ts'

import type { CliHost } from '../../../core/cli-runtime/cli-host.ts'
import { createHermesRuntimeFactory } from './factory.ts'
import { resolveHermesCommand } from './resolve-command.ts'

vi.mock('../login-shell-env.ts', () => ({
  loadLoginShellEnvironment: vi.fn(async () => ({ PATH: '/usr/bin' })),
}))
vi.mock('./resolve-command.ts', () => ({
  resolveHermesCommand: vi.fn(async (_env: unknown, _platform: unknown, _override: unknown, profileId: string) => ({
    command: `/bin/hermes-${profileId}`,
    args: ['-p', profileId, 'acp'],
  })),
}))

type HostPoolInstance = {
  createOptions: (key: string) => unknown
  acquire: Mock
  release: Mock
  warm: Mock
  dispose: Mock
}
const hostPoolInstances: HostPoolInstance[] = []
const AcpHostPoolMock = vi.fn(function (this: HostPoolInstance, createOptions: (key: string) => unknown) {
  this.createOptions = createOptions
  this.acquire = vi.fn(async (key: string) => ({ __hostFor: key }))
  this.release = vi.fn()
  this.warm = vi.fn(async () => undefined)
  this.dispose = vi.fn(async () => undefined)
  hostPoolInstances.push(this)
})
vi.mock('../acp/host.ts', () => ({
  get AcpHostPool() {
    return AcpHostPoolMock
  },
}))

const AcpCliRuntimeMock = vi.fn(function (this: { runtimeId: string; options: unknown }, runtimeId: string, options: unknown) {
  this.runtimeId = runtimeId
  this.options = options
})
vi.mock('../acp/AcpCliRuntime.ts', () => ({
  get AcpCliRuntime() {
    return AcpCliRuntimeMock
  },
}))

const mockedLoadLoginShellEnvironment = vi.mocked(loadLoginShellEnvironment)
const mockedResolveHermesCommand = vi.mocked(resolveHermesCommand)

const getCliPath = vi.fn(() => '/configured/hermes')
const host = { vaultPath: '/vault', getCliPath } as unknown as CliHost

type CapturedRuntimeOptions = {
  cwd: string
  resolveHost: () => Promise<unknown>
  sessionRecovery?: { resolveHost: () => Promise<unknown> }
  releaseHost?: () => void
  compactCommand?: string
}

describe('createHermesRuntimeFactory', () => {
  beforeEach(() => {
    hostPoolInstances.length = 0
    AcpHostPoolMock.mockClear()
    AcpCliRuntimeMock.mockClear()
    getCliPath.mockClear()
    mockedLoadLoginShellEnvironment.mockClear()
    mockedResolveHermesCommand.mockClear()
  })

  it('constructs one shared host pool up front', async () => {
    await createHermesRuntimeFactory({ host, vaultPath: '/vault' })
    expect(hostPoolInstances).toHaveLength(1)
  })

  it('keys the pool by the create-time profileId, defaulting to "default" when absent', async () => {
    const factory = await createHermesRuntimeFactory({
      host,
      vaultPath: '/vault',
    })
    const pool = hostPoolInstances[0]

    factory.create({ host, vaultPath: '/vault', profileId: 'work' })
    factory.create({ host, vaultPath: '/vault' })

    const [withProfile, withoutProfile] = AcpCliRuntimeMock.mock.calls as unknown as [string, CapturedRuntimeOptions][]
    await withProfile[1].resolveHost()
    await withoutProfile[1].resolveHost()

    expect(pool.acquire).toHaveBeenNthCalledWith(1, 'work')
    expect(pool.acquire).toHaveBeenNthCalledWith(2, 'default')
  })

  it('resolves per-key launch args through resolveHermesCommand, forwarding the profile id', async () => {
    const factory = await createHermesRuntimeFactory({
      host,
      vaultPath: '/vault',
    })
    const pool = hostPoolInstances[0]

    const options = pool.createOptions('research') as {
      resolveProcessOptions: () => Promise<unknown>
    }
    await expect(options.resolveProcessOptions()).resolves.toEqual({
      command: '/bin/hermes-research',
      args: ['-p', 'research', 'acp'],
      cwd: '/vault',
    })
    expect(mockedResolveHermesCommand).toHaveBeenCalledWith({ PATH: '/usr/bin' }, process.platform, '/configured/hermes', 'research')
    expect(getCliPath).toHaveBeenCalledWith('hermes')

    void factory
  })

  it("wires sessionRecovery to the default profile's host, distinct from the conversation's own profile", async () => {
    const factory = await createHermesRuntimeFactory({
      host,
      vaultPath: '/vault',
    })
    const pool = hostPoolInstances[0]

    factory.create({ host, vaultPath: '/vault', profileId: 'work' })
    const options = AcpCliRuntimeMock.mock.calls[0][1] as CapturedRuntimeOptions

    const primaryHost = await options.resolveHost()
    const fallbackHost = await options.sessionRecovery!.resolveHost()

    expect(pool.acquire).toHaveBeenNthCalledWith(1, 'work')
    expect(pool.acquire).toHaveBeenNthCalledWith(2, 'default')
    expect(primaryHost).not.toBe(fallbackHost)
  })

  it('releaseHost() releases every pool key this runtime actually acquired, including a triggered fallback', async () => {
    const factory = await createHermesRuntimeFactory({
      host,
      vaultPath: '/vault',
    })
    const pool = hostPoolInstances[0]

    factory.create({ host, vaultPath: '/vault', profileId: 'work' })
    const options = AcpCliRuntimeMock.mock.calls[0][1] as CapturedRuntimeOptions

    await options.resolveHost()
    await options.sessionRecovery!.resolveHost()
    options.releaseHost!()

    expect(pool.release).toHaveBeenCalledWith('work')
    expect(pool.release).toHaveBeenCalledWith('default')
    expect(pool.release).toHaveBeenCalledTimes(2)
  })

  it('releaseHost() only releases what was actually acquired when sessionRecovery never fires', async () => {
    const factory = await createHermesRuntimeFactory({
      host,
      vaultPath: '/vault',
    })
    const pool = hostPoolInstances[0]

    factory.create({ host, vaultPath: '/vault', profileId: 'work' })
    const options = AcpCliRuntimeMock.mock.calls[0][1] as CapturedRuntimeOptions

    await options.resolveHost()
    options.releaseHost!()

    expect(pool.release).toHaveBeenCalledTimes(1)
    expect(pool.release).toHaveBeenCalledWith('work')
  })

  it('warm() always warms the default profile', async () => {
    const factory = await createHermesRuntimeFactory({
      host,
      vaultPath: '/vault',
    })
    const pool = hostPoolInstances[0]

    await factory.warm?.()
    expect(pool.warm).toHaveBeenCalledWith('default')
  })

  it('dispose() tears down the whole shared pool', async () => {
    const factory = await createHermesRuntimeFactory({
      host,
      vaultPath: '/vault',
    })
    const pool = hostPoolInstances[0]

    await factory.dispose?.()
    expect(pool.dispose).toHaveBeenCalledTimes(1)
  })
})
