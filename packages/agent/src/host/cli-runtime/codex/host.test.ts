import { describe, expect, it, vi } from 'vitest'
import { CodexAppServerHostPool } from './host.ts'
import type { CodexProcessLike } from './process.ts'

const silent = (): CodexProcessLike & { shutdown: ReturnType<typeof vi.fn> } => ({
  write: () => undefined,
  onLine: () => () => undefined,
  onExit: () => () => undefined,
  getStderrSnapshot: () => '',
  shutdown: vi.fn(async () => undefined),
})

describe('the process all Codex conversations share', () => {
  it('is not started once the pool is disposed of', async () => {
    let resolveOptions = (_: { command: string; cwd: string }) => {}
    const createProcess = vi.fn(async () => silent())
    const pool = new CodexAppServerHostPool({
      command: 'codex',
      cwd: '/',
      createProcess,
      resolveProcessOptions: () => new Promise((done) => (resolveOptions = done)),
    })
    const warming = pool.warm()
    await new Promise((done) => setTimeout(done))
    await pool.dispose()
    resolveOptions({ command: 'codex', cwd: '/' })
    await expect(warming).rejects.toThrow(/disposed/)
    await expect(pool.acquire()).rejects.toThrow(/disposed/)
    expect(createProcess).not.toHaveBeenCalled()
  })

  it('is ended when it comes up after the pool was disposed of', async () => {
    const process = silent()
    let started = () => {}
    const createProcess = vi.fn(() => new Promise<CodexProcessLike>((done) => (started = () => done(process))))
    const pool = new CodexAppServerHostPool({ command: 'codex', cwd: '/', createProcess })
    const warming = pool.warm()
    await vi.waitFor(() => expect(createProcess).toHaveBeenCalled())
    await pool.dispose()
    started()
    await expect(warming).rejects.toThrow(/disposed/)
    expect(process.shutdown).toHaveBeenCalled()
  })
})
