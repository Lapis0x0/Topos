import { afterEach, describe, expect, it, vi } from 'vitest'
import type { IndexRun } from '../shared/runs.ts'
import { IndexService, type IndexServiceDeps, type RunOptions } from './indexService.ts'
import type { ReconcileResult } from './reconcile.ts'

const done: ReconcileResult = { permanentFailedPaths: [], chunkifyFailedPaths: [], embedded: 0 }
const manual: RunOptions = { mode: 'sync', trigger: 'manual', retryPolicy: 'transient' }
const MINUTE = 60_000

function create(execute: IndexServiceDeps['execute'], stored: Record<string, Partial<IndexRun>> | null = null) {
  const save = vi.fn(async (_runs: Record<string, IndexRun>) => {})
  const service = new IndexService({
    execute,
    knowledgeBaseIds: () => ['a', 'b'],
    load: async () => stored,
    save,
    onChange: () => {},
  })
  return { service, save }
}

/** An execute that waits until it is let go. */
function gate() {
  const calls: { kbId: string; options: Parameters<IndexServiceDeps['execute']>[1]; finish(): void; fail(error: unknown): void }[] = []
  const execute: IndexServiceDeps['execute'] = (kbId, options) =>
    new Promise((resolve, reject) => {
      options.signal.addEventListener('abort', () => reject(options.signal.reason))
      calls.push({ kbId, options, finish: () => resolve(done), fail: reject })
    })
  return { calls, execute }
}

afterEach(() => void vi.useRealTimers())

describe('IndexService', () => {
  it('publishes progress while running, then completes', async () => {
    const { calls, execute } = gate()
    const { service } = create(execute)
    const result = service.request('a', manual)
    calls[0]!.options.onProgress({ totalFiles: 2, completedFiles: 1, totalChunks: 4, completedChunks: 3 })
    expect(service.run('a')).toMatchObject({ status: 'running', completedChunks: 3 })
    calls[0]!.finish()
    await expect(result).resolves.toBe(done)
    expect(service.run('a').status).toBe('completed')
  })

  it('runs a second base after the first', async () => {
    const { calls, execute } = gate()
    const { service } = create(execute)
    void service.request('a', manual)
    const second = service.request('b', manual)
    expect(calls).toHaveLength(1)
    expect(service.run('b').status).toBe('queued')
    calls[0]!.finish()
    await vi.waitFor(() => expect(calls).toHaveLength(2))
    calls[1]!.finish()
    await second
  })

  it('folds requests for a running base into one following run', async () => {
    const { calls, execute } = gate()
    const { service } = create(execute)
    void service.request('a', manual)
    const second = service.request('a', { ...manual, paths: ['x.md'] })
    const third = service.request('a', { ...manual, mode: 'rebuild', paths: ['y.md'] })
    calls[0]!.finish()
    await vi.waitFor(() => expect(calls).toHaveLength(2))
    expect(calls[1]!.options).toMatchObject({ mode: 'rebuild', paths: ['x.md', 'y.md'] })
    calls[1]!.finish()
    await Promise.all([second, third])
    expect(calls).toHaveLength(2)
  })

  it('tries a transient manual failure again, three times', async () => {
    vi.useFakeTimers()
    const execute = vi.fn(async () => {
      throw Object.assign(new Error('busy'), { status: 503 })
    })
    const { service } = create(execute)
    await expect(service.request('a', manual)).rejects.toThrow('busy')
    expect(service.run('a')).toMatchObject({ status: 'retry_scheduled', retryCount: 1 })
    await vi.advanceTimersByTimeAsync(50 * MINUTE)
    expect(execute).toHaveBeenCalledTimes(4)
    expect(service.run('a').status).toBe('failed')
  })

  it('does not try a permanent failure again', async () => {
    const { service } = create(async () => {
      throw Object.assign(new Error('bad key'), { status: 401 })
    })
    await expect(service.request('a', manual)).rejects.toThrow()
    expect(service.run('a')).toMatchObject({ status: 'failed', failureKind: 'permanent', failureHttpStatus: 401 })
  })

  it('resumes an interrupted rebuild as a sync', async () => {
    vi.useFakeTimers()
    const execute = vi.fn(async () => done)
    const { service } = create(execute, { a: { status: 'running', mode: 'rebuild', trigger: 'manual', retryPolicy: 'transient' } })
    await service.initialize()
    expect(service.run('a')).toMatchObject({ status: 'retry_scheduled', failureKind: 'interrupted' })
    await vi.advanceTimersByTimeAsync(15_000)
    expect(execute).toHaveBeenCalledWith('a', expect.objectContaining({ mode: 'sync' }))
  })

  it('shows an interrupted run that is not retried as failed, and drops bases that are gone', async () => {
    const { service } = create(async () => done, { a: { status: 'running', mode: 'sync' }, gone: { status: 'failed' } })
    await service.initialize()
    expect(service.run('a').status).toBe('failed')
    expect(service.runs.has('gone')).toBe(false)
  })

  it('keeps the files the model refused until a clean run', async () => {
    let refused = ['bad.md']
    const { service } = create(async () => ({ ...done, permanentFailedPaths: refused }))
    await service.request('a', manual)
    expect(service.run('a').permanentFailedPaths).toEqual(['bad.md'])
    refused = []
    await service.request('a', manual)
    expect(service.run('a').permanentFailedPaths).toBeUndefined()
  })

  it('cancels the running run and the one waiting behind it', async () => {
    const { calls, execute } = gate()
    const { service } = create(execute)
    const first = service.request('a', manual)
    const second = service.request('a', manual)
    service.cancel('a')
    await expect(first).rejects.toThrow()
    await expect(second).rejects.toThrow()
    await service.idle('a')
    expect(service.run('a').status).toBe('idle')
    expect(calls).toHaveLength(1)
  })

  it('forgets a base that is queued', async () => {
    const { calls, execute } = gate()
    const { service } = create(execute)
    void service.request('a', manual).catch(() => {})
    const queued = service.request('b', manual)
    const forgotten = service.forget('b')
    await expect(queued).rejects.toThrow()
    await forgotten
    expect(service.runs.has('b')).toBe(false)
    calls[0]!.finish()
    await service.idle()
  })
})
