import { describe, it, expect, vi } from 'vitest'
import { CodexAppServerProcess } from './process.ts'

vi.mock('shell-env', () => ({ shellEnvSync: () => ({}) }))

describe('CodexAppServerProcess', () => {
  it('rejects a missing executable without leaking an uncaught child error', async () => {
    const command = `missing-codex-${Date.now()}-${Math.random()}`
    const globals = globalThis as typeof globalThis & {
      require?: NodeJS.Require
    }
    const originalRequire = globals.require
    globals.require = require

    try {
      await expect(CodexAppServerProcess.start({ command, cwd: process.cwd() })).rejects.toThrow(
        new RegExp(`Failed to start Codex app-server \\(${command}\\).*(ENOENT|not found)`),
      )
    } finally {
      globals.require = originalRequire
    }
  })

  it('outlives a CLI that ends while it is written to', async () => {
    const uncaught = vi.fn()
    process.once('uncaughtException', uncaught)
    // reads nothing and leaves at once
    const cli = await CodexAppServerProcess.start({ command: '/usr/bin/true', cwd: process.cwd() })
    const ended = new Promise<void>((done) => cli.onExit(() => done()))
    try {
      for (let i = 0; i < 200; i++) cli.write('x'.repeat(65536))
    } catch {
      // the pipe is known to be closed
    }
    await ended
    await new Promise((done) => setTimeout(done, 20))
    process.off('uncaughtException', uncaught)
    expect(uncaught).not.toHaveBeenCalled()
  })
})
