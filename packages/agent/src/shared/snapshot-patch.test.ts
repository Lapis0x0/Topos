import { describe, expect, it } from 'vitest'
import type { CliConversationSnapshot } from '../core/cli-runtime/conversation.ts'
import type { ChatAssistantMessage, ChatMessage, ChatUserMessage } from '../types/chat.ts'
import { applySnapshotPatch, diffSnapshot } from './snapshot-patch.ts'

const user = (id: string): ChatUserMessage => ({ role: 'user', id, content: null, promptContent: null, mentionables: [] })
const answer = (id: string, content: string, more: Partial<ChatAssistantMessage> = {}): ChatAssistantMessage => ({
  role: 'assistant',
  id,
  content,
  ...more,
})
const NONE: CliConversationSnapshot['compactionBoundaries'] = []
const snapshot = (messages: ChatMessage[], more: Partial<CliConversationSnapshot> = {}): CliConversationSnapshot => ({
  surfaceId: 's',
  runtimeId: 'codex',
  runState: 'running',
  sessionRef: null,
  configuration: null,
  compactionBoundaries: NONE,
  error: null,
  messages,
  ...more,
})

/** The patch as it arrives: a copy with nothing shared. */
const sent = (previous: CliConversationSnapshot, next: CliConversationSnapshot) => {
  const patch = diffSnapshot(previous, next)!
  return { patch, result: applySnapshotPatch(previous, structuredClone(patch)) }
}

describe('snapshot patches', () => {
  it('sends only the characters an answer grew by', () => {
    const first = user('u')
    const previous = snapshot([first, answer('a', '间隔', { reasoning: '想' })])
    const next = snapshot([first, answer('a', '间隔重复', { reasoning: '想好了' })])
    const { patch, result } = sent(previous, next)
    expect(patch).toEqual({ growth: [{ id: 'a', content: '重复', reasoning: '好了' }] })
    expect(result).toEqual(next)
    expect(result.messages[0]).toBe(first)
  })

  it('sends a message whole when more than its text changed', () => {
    const previous = snapshot([answer('a', 'one')])
    const next = snapshot([answer('a', 'two')])
    const { patch, result } = sent(previous, next)
    expect(patch.messages).toEqual(next.messages)
    expect(result).toEqual(next)
  })

  it('adds, removes and reorders messages, and drops fields that are gone', () => {
    const [a, b, c] = [user('a'), user('b'), user('c')]
    const added = sent(snapshot([a]), snapshot([a, b]))
    expect(added.patch).toEqual({ messages: [b] })
    const next = snapshot([c, a], { runState: 'completed' })
    const changed = sent(snapshot([a, b], { error: 'x' }), next)
    expect(changed.patch).toEqual({ fields: { error: null, runState: 'completed' }, messages: [c], order: ['c', 'a'] })
    expect(changed.result).toEqual(next)
  })

  it('says nothing when nothing changed', () => {
    const message = user('a')
    expect(diffSnapshot(snapshot([message]), snapshot([message]))).toEqual(null)
  })
})
