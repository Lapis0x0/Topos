import { describe, expect, it, vi } from 'vitest'
import type { ConversationEntry } from '../core/conversations/types.ts'
import { ConversationStore } from './conversation-store.ts'

const entry = (id: string): ConversationEntry => ({
  id,
  title: id,
  createdAt: 1,
  updatedAt: 1,
  sortKey: 1,
  cliSession: { runtimeId: 'codex', nativeSessionId: `session-${id}` },
})

function store(kept: Record<string, unknown> = {}) {
  const files = {
    read: async (name: string) => structuredClone(kept[name] ?? null),
    write: async (name: string, value: unknown) => void (kept[name] = structuredClone(value)),
  }
  const changed = vi.fn()
  return { conversations: new ConversationStore(files, changed), changed, kept }
}

describe('the list of conversations', () => {
  it('is there after a restart', async () => {
    const { conversations, kept } = store()
    await conversations.put(entry('a'))
    await conversations.put(entry('b'))
    await conversations.remove(['a'])
    expect(await store(kept).conversations.list()).toEqual([entry('b')])
  })

  it('changes and takes away single fields, and leaves out conversations that are gone', async () => {
    const { conversations, changed } = store()
    await conversations.put({ ...entry('a'), projectId: 'p' })
    await conversations.patch([
      { id: 'a', patch: { isPinned: true, projectId: null } },
      { id: 'gone', patch: { isPinned: true } },
    ])
    expect(changed).toHaveBeenLastCalledWith([{ ...entry('a'), isPinned: true }])
  })

  it('does not write over a list it cannot read', async () => {
    const { conversations, kept } = store({ 'conversations.json': { version: 2 } })
    await expect(conversations.put(entry('a'))).rejects.toThrow()
    expect(kept).toEqual({ 'conversations.json': { version: 2 } })
    // once it can be read, it is, without a restart
    kept['conversations.json'] = { version: 1, conversations: [entry('b')] }
    await conversations.put(entry('a'))
    expect((await conversations.list()).map(({ id }) => id)).toEqual(['b', 'a'])
  })

  it('names a conversation only while it still has the title it had', async () => {
    const { conversations } = store()
    await conversations.put(entry('a'))
    expect(await conversations.retitle('a', 'a', 'Apples')).toBe(true)
    await conversations.patch([{ id: 'a', patch: { title: 'Mine' } }])
    expect(await conversations.retitle('a', 'Apples', 'Pears')).toBe(false)
    expect((await conversations.get('a'))?.title).toBe('Mine')
  })
})
