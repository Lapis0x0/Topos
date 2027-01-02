import { describe, expect, it } from 'vitest'
import type { CliActiveRunState } from '../core/cli-runtime/types.ts'
import type { CliRuntimeRunState } from '../core/cli-runtime/types.ts'
import { runNotices } from './run-notices.ts'

const run = (runState: CliActiveRunState) => [{ conversationId: 'a', runtimeId: 'topos' as const, runState }]

describe('runNotices', () => {
  const watch = () => {
    let end: CliRuntimeRunState = 'completed'
    const next = runNotices(() => end)
    const kinds = (...args: Parameters<typeof next>) => next(...args).map(({ kind }) => kind)
    return { kinds, endAs: (state: CliRuntimeRunState) => (end = state) }
  }

  it('tells each time a run starts waiting, and when it ends', () => {
    const { kinds } = watch()
    expect(kinds(run('running'))).toEqual([])
    expect(kinds(run('waiting_for_approval'))).toEqual(['approval'])
    expect(kinds(run('waiting_for_approval'))).toEqual([])
    expect(kinds(run('running'))).toEqual([])
    expect(kinds(run('waiting_for_user'))).toEqual(['approval'])
    expect(kinds([])).toEqual(['completed'])
  })

  it('tells a failure, and says nothing of a run the person stopped', () => {
    const { kinds, endAs } = watch()
    kinds(run('running'))
    endAs('error')
    expect(kinds([])).toEqual(['error'])
    kinds(run('running'))
    endAs('idle')
    expect(kinds([])).toEqual([])
  })
})
