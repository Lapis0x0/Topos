import { describe, it, expect, beforeEach, vi, type Mock } from 'vitest'

import { loadLoginShellEnvironment } from '../login-shell-env.ts'

import type { CliHost } from '../../../core/cli-runtime/cli-host.ts'
import { createGrokRuntimeFactory } from './factory.ts'
import { resolveGrokCommand } from './resolve-command.ts'

vi.mock('../login-shell-env.ts', () => ({
  loadLoginShellEnvironment: vi.fn(async () => ({ PATH: '/usr/bin' })),
}))
vi.mock('./resolve-command.ts', () => ({
  resolveGrokCommand: vi.fn(async () => ({
    command: '/bin/grok',
    args: ['--no-auto-update', '--permission-mode', 'default', 'agent', '--no-leader', 'stdio'],
  })),
}))

type HostPoolInstance = {
  createOptions: (key: string) => unknown
  acquire: Mock
  release: Mock
  dispose: Mock
}
const hostPoolInstances: HostPoolInstance[] = []
const AcpHostPoolMock = vi.fn(function (this: HostPoolInstance, createOptions: (key: string) => unknown) {
  this.createOptions = createOptions
  this.acquire = vi.fn(async (key: string) => ({ __hostFor: key }))
  this.release = vi.fn()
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

const getCliPath = vi.fn(() => '/configured/grok')
const host = { vaultPath: '/vault', getCliPath } as unknown as CliHost

type CapturedRuntimeOptions = {
  cwd: string
  resolveHost: () => Promise<unknown>
  releaseHost: () => void
}

describe('createGrokRuntimeFactory', () => {
  beforeEach(() => {
    hostPoolInstances.length = 0
    AcpHostPoolMock.mockClear()
    AcpCliRuntimeMock.mockClear()
    getCliPath.mockClear()
    vi.mocked(loadLoginShellEnvironment).mockClear()
    vi.mocked(resolveGrokCommand).mockClear()
  })

  it('resolves the official ACP command for the vault on every host spawn', async () => {
    await createGrokRuntimeFactory({ host, vaultPath: '/vault' })
    const pool = hostPoolInstances[0]
    const hostOptions = pool.createOptions('default') as {
      runtimeId: string
      clientName: string
      resolveProcessOptions: () => Promise<unknown>
      selectAuthMethod: (init: { authMethods?: Array<{ id: string; name: string }> }) => string
    }

    await expect(hostOptions.resolveProcessOptions()).resolves.toEqual({
      command: '/bin/grok',
      args: ['--no-auto-update', '--permission-mode', 'default', 'agent', '--no-leader', 'stdio'],
      cwd: '/vault',
      env: { XAI_API_KEY: '', GROK_API_KEY: '' },
    })
    expect(hostOptions.runtimeId).toBe('grok')
    expect(hostOptions.clientName).toBe('topos')
    expect(getCliPath).toHaveBeenCalledWith('grok')
    expect(vi.mocked(resolveGrokCommand)).toHaveBeenCalledWith({ PATH: '/usr/bin' }, process.platform, '/configured/grok')
    expect(
      hostOptions.selectAuthMethod({
        authMethods: [{ id: 'cached_token', name: 'Cached token' }],
      }),
    ).toBe('cached_token')
  })

  it('creates a Grok runtime backed by one acquired host and releases it on dispose', async () => {
    const factory = await createGrokRuntimeFactory({
      host,
      vaultPath: '/vault',
    })
    const pool = hostPoolInstances[0]

    factory.create({ host, vaultPath: '/vault' })
    const [runtimeId, options] = AcpCliRuntimeMock.mock.calls[0] as unknown as [string, CapturedRuntimeOptions]
    expect(runtimeId).toBe('grok')
    expect(options.cwd).toBe('/vault')
    expect(await options.resolveHost()).toEqual({ __hostFor: 'default' })
    expect(await options.resolveHost()).toEqual({ __hostFor: 'default' })
    expect(pool.acquire).toHaveBeenCalledTimes(1)

    options.releaseHost()
    options.releaseHost()
    expect(pool.release).toHaveBeenCalledTimes(1)
    expect(pool.release).toHaveBeenCalledWith('default')
  })

  it('disposes the shared host pool', async () => {
    const factory = await createGrokRuntimeFactory({
      host,
      vaultPath: '/vault',
    })
    await factory.dispose?.()
    expect(hostPoolInstances[0].dispose).toHaveBeenCalledTimes(1)
  })
})
