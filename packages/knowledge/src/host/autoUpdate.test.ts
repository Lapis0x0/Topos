import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS, type KnowledgeSettingsValues } from '../shared/settings.ts'
import { AutoUpdater } from './autoUpdate.ts'

const MINUTE = 60_000
const base = (id: string, include: string[] = []) => ({ id, name: id, description: '', include, exclude: [] })

function create(patch: Partial<KnowledgeSettingsValues> = {}, ready = true) {
  const settings: KnowledgeSettingsValues = {
    ...DEFAULT_SETTINGS,
    enabled: true,
    embedding: { provider: 'fake', model: 'm' },
    knowledgeBases: [base('kb-a')],
    ...patch,
  }
  let retries = 0
  const runIndex = vi.fn(async (_kbId: string, _paths: string[] | undefined) => {
    retries = 0
  })
  const markRetryScheduled = vi.fn((_kbId: string, next: { retryCount: number }) => {
    retries = next.retryCount
  })
  const updater = new AutoUpdater({
    settings: () => settings,
    ready: () => ready,
    runIndex,
    retryCount: () => retries,
    markRetryScheduled,
    clearRetryScheduled: () => {},
  })
  return { updater, settings, runIndex, markRetryScheduled }
}

const transient = () => Object.assign(new Error('slow down'), { status: 429 })

describe('AutoUpdater', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())

  it('waits for five minutes of idle time before an update', async () => {
    const { updater, runIndex } = create()
    updater.changed('foo.md')
    await vi.advanceTimersByTimeAsync(5 * MINUTE - 1000)
    expect(runIndex).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1000)
    expect(runIndex).toHaveBeenCalledWith('kb-a', ['foo.md'])
  })

  it('makes one run of repeated edits', async () => {
    const { updater, runIndex } = create()
    updater.changed('foo.md')
    await vi.advanceTimersByTimeAsync(30_000)
    updater.changed('foo.md')
    await vi.advanceTimersByTimeAsync(5 * MINUTE - 1000)
    expect(runIndex).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1000)
    expect(runIndex).toHaveBeenCalledTimes(1)
  })

  it.each([{ enabled: false }, { autoUpdate: false }, { embedding: null }])('does not run with %o', async (patch) => {
    const { updater, runIndex } = create(patch)
    updater.changed('foo.md')
    await vi.advanceTimersByTimeAsync(5 * MINUTE)
    expect(runIndex).not.toHaveBeenCalled()
  })

  it('waits for a local model to be downloaded', async () => {
    const { updater, runIndex } = create({}, false)
    updater.changed('foo.md')
    await vi.advanceTimersByTimeAsync(5 * MINUTE)
    expect(runIndex).not.toHaveBeenCalled()
  })

  it('ignores files that are not indexed', async () => {
    const { updater, runIndex } = create()
    updater.changed('foo.png')
    await vi.advanceTimersByTimeAsync(5 * MINUTE)
    expect(runIndex).not.toHaveBeenCalled()
  })

  it('keeps bases with different scopes apart', async () => {
    const { updater, runIndex } = create({ knowledgeBases: [base('kb-a', ['A']), base('kb-b', ['B'])] })
    updater.changed('A/note.md')
    await vi.advanceTimersByTimeAsync(5 * MINUTE)
    expect(runIndex.mock.calls).toEqual([['kb-a', ['A/note.md']]])
  })

  it('looks at the whole vault after a folder moved', async () => {
    const { updater, runIndex } = create()
    updater.changed('folder', true)
    await vi.advanceTimersByTimeAsync(5 * MINUTE)
    expect(runIndex).toHaveBeenCalledWith('kb-a', undefined)
  })

  it('tries a transient failure again after 5, 15 and 30 minutes, then stops', async () => {
    const { updater, runIndex, markRetryScheduled } = create()
    runIndex.mockRejectedValue(transient())
    updater.changed('foo.md')
    await vi.advanceTimersByTimeAsync(5 * MINUTE)
    expect(runIndex).toHaveBeenCalledTimes(1)
    for (const [minutes, calls] of [
      [5, 2],
      [15, 3],
      [30, 4],
    ] as const) {
      await vi.advanceTimersByTimeAsync(minutes * MINUTE)
      expect(runIndex).toHaveBeenCalledTimes(calls)
    }
    await vi.advanceTimersByTimeAsync(60 * MINUTE)
    expect(runIndex).toHaveBeenCalledTimes(4)
    expect(markRetryScheduled).toHaveBeenCalledTimes(3)
    // the failed paths are still to do, and only an explicit run resets the budget
    expect(runIndex).toHaveBeenLastCalledWith('kb-a', ['foo.md'])
  })

  it('does not try a permanent failure again', async () => {
    const { updater, runIndex } = create()
    runIndex.mockRejectedValue(Object.assign(new Error('bad key'), { status: 401 }))
    updater.changed('foo.md')
    await vi.advanceTimersByTimeAsync(60 * MINUTE)
    expect(runIndex).toHaveBeenCalledTimes(1)
  })

  it('keeps a retried whole-vault run whole', async () => {
    const { updater, runIndex } = create()
    runIndex.mockRejectedValueOnce(transient())
    updater.changed('folder', true)
    await vi.advanceTimersByTimeAsync(10 * MINUTE)
    expect(runIndex.mock.calls).toEqual([
      ['kb-a', undefined],
      ['kb-a', undefined],
    ])
  })

  it('takes up a stored retry', async () => {
    const { updater, runIndex } = create()
    updater.restore('kb-a', Date.now() + MINUTE)
    await vi.advanceTimersByTimeAsync(MINUTE)
    expect(runIndex).toHaveBeenCalledWith('kb-a', undefined)
  })
})
