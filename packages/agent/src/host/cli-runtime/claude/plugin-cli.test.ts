import { describe, it, expect, beforeEach, vi } from 'vitest'
import { execFile } from 'node:child_process'

vi.mock('node:child_process', () => ({
  execFile: vi.fn(),
}))

vi.mock('./process.ts', () => ({
  resolveClaudeProcessSupport: vi.fn(),
}))

import { changePlugin, listPlugins, runClaudePluginCli } from './plugin-cli.ts'
import { resolveClaudeProcessSupport } from './process.ts'
import type { ClaudeProcessSupport } from './types.ts'

const mockedExecFile = vi.mocked(execFile)
const mockedResolveProcessSupport = vi.mocked(resolveClaudeProcessSupport)

type ExecFileCallback = (error: unknown, result: { stdout: string; stderr: string }) => void

const processSupport: ClaudeProcessSupport = {
  cliPath: '/usr/local/bin/claude',
  nodePath: null,
  env: { PATH: '/usr/local/bin' },
  createAbortController: () => new AbortController(),
  spawnClaudeCodeProcess: vi.fn() as unknown as ClaudeProcessSupport['spawnClaudeCodeProcess'],
}

const mockExecOnce = (handler: (file: string, args: readonly string[]) => { stdout?: string; stderr?: string; error?: unknown }): void => {
  mockedExecFile.mockImplementationOnce((file: unknown, args: unknown, _options: unknown, callback: unknown) => {
    const result = handler(file as string, args as readonly string[])
    const cb = callback as ExecFileCallback
    if (result.error) {
      cb(result.error, {
        stdout: result.stdout ?? '',
        stderr: result.stderr ?? '',
      })
    } else {
      cb(null, { stdout: result.stdout ?? '', stderr: result.stderr ?? '' })
    }
    return {} as ReturnType<typeof execFile>
  })
}

describe('Claude plugin CLI runner', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockedResolveProcessSupport.mockResolvedValue(processSupport)
  })

  it('parses the installed and available plugins from list --json --available', async () => {
    const payload = {
      installed: [
        {
          id: 'agent-sdk-dev@claude-plugins-official',
          version: 'unknown',
          scope: 'user',
          enabled: true,
          installPath: '/Users/me/.claude/plugins/agent-sdk-dev',
          installedAt: '2026-08-01T00:00:00.000Z',
          lastUpdated: '2026-08-01T00:00:00.000Z',
        },
      ],
      available: [
        {
          pluginId: 'agent-sdk-dev@claude-plugins-official',
          name: 'agent-sdk-dev',
          description: 'Agent SDK dev tools',
          marketplaceName: 'claude-plugins-official',
          source: 'https://example.com/marketplace.json',
          installCount: 123,
        },
      ],
    }
    mockExecOnce(() => ({ stdout: JSON.stringify(payload), stderr: '' }))

    const result = await listPlugins()

    expect(result).toEqual({ ok: true, data: payload })
    expect(mockedExecFile).toHaveBeenCalledWith(
      '/usr/local/bin/claude',
      ['plugin', 'list', '--json', '--available'],
      expect.objectContaining({
        env: processSupport.env,
        timeout: 20_000,
      }),
      expect.any(Function),
    )
  })

  it('returns ok:false with the stderr text on a non-zero exit', async () => {
    mockExecOnce(() => ({
      stdout: '',
      stderr: 'Error: plugin not found',
      error: Object.assign(new Error('Command failed'), {
        stdout: '',
        stderr: 'Error: plugin not found',
        code: 1,
      }),
    }))

    const result = await runClaudePluginCli(['enable', 'missing-plugin'])

    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.error).toContain('plugin not found')
    }
  })

  it('returns ok:false when JSON parsing fails', async () => {
    mockExecOnce(() => ({ stdout: 'not json', stderr: '' }))

    const result = await listPlugins()

    expect(result.ok).toBe(false)
  })

  it.each(['install', 'uninstall', 'enable', 'disable'] as const)('runs claude plugin %s for the scope given', async (action) => {
    mockExecOnce(() => ({ stdout: '✔ Done', stderr: '' }))

    await changePlugin({ action, id: 'agent-sdk-dev@claude-plugins-official', scope: 'project' })

    expect(mockedExecFile).toHaveBeenCalledWith(
      '/usr/local/bin/claude',
      ['plugin', action, 'agent-sdk-dev@claude-plugins-official', '--scope', 'project'],
      expect.any(Object),
      expect.any(Function),
    )
  })

  it('reuses the resolved process support for the same configured CLI path', async () => {
    mockExecOnce(() => ({ stdout: '{}', stderr: '' }))
    mockExecOnce(() => ({ stdout: '{}', stderr: '' }))

    await runClaudePluginCli(['list', '--json'], {
      configuredCliPath: '/custom/claude',
      parseJson: true,
    })
    await runClaudePluginCli(['list', '--json'], {
      configuredCliPath: '/custom/claude',
      parseJson: true,
    })

    expect(mockedResolveProcessSupport).toHaveBeenCalledTimes(1)
  })
})
