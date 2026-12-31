import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Context, Service } from '@topos/cordis'
import { PendingEditsClient } from './pending-edits.ts'

let hear: (changed: Record<string, string | null>) => void
const answers: (() => void)[] = []
const told: [string, string | null][] = []

class StubRemote extends Service {
  constructor(ctx: Context) {
    super(ctx, 'remote')
  }
  service() {
    return {
      all: async () => ({ 'a.md': 'one' }),
      set: (path: string, original: string | null) => {
        told.push([path, original])
        return new Promise<void>((done) => answers.push(done))
      },
    }
  }
  subscribe(_topic: string, listener: typeof hear) {
    hear = listener
    return () => undefined
  }
}

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

it('is ahead of the host while the person writes', async () => {
  const root = new Context()
  await root.use((ctx: Context) => {
    ctx.use(StubRemote)
    ctx.use(PendingEditsClient)
  })
  await vi.advanceTimersByTimeAsync(0)
  const { pendingEdits } = root
  const now = () => pendingEdits.originals.getSnapshot().get('a.md')
  expect(now()).toBe('one')
  pendingEdits.set('a.md', 'one!')
  pendingEdits.set('a.md', 'one!!')
  await vi.advanceTimersByTimeAsync(300)
  expect(told).toEqual([['a.md', 'one!!']])
  pendingEdits.set('a.md', 'one!!!')
  // the host's answer to the last time comes when there is more
  hear({ 'a.md': 'one!!', 'b.md': 'other' })
  answers.shift()!()
  await vi.advanceTimersByTimeAsync(0)
  expect(now()).toBe('one!!!')
  expect(pendingEdits.originals.getSnapshot().get('b.md')).toBe('other')
  await vi.advanceTimersByTimeAsync(300)
  answers.shift()!()
  await vi.advanceTimersByTimeAsync(0)
  hear({ 'a.md': null })
  expect(now()).toBeUndefined()
})
