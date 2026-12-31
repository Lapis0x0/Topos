import type { CliConversationSnapshot } from '../core/cli-runtime/conversation.ts'
import type { ChatMessage } from '../types/chat.ts'

/** Text an answer or a thought grew by since the last patch. */
export interface TextGrowth {
  id: string
  content?: string
  reasoning?: string
}

/**
 * What changed between two snapshots of a conversation. A long answer grows
 * by a few characters many times a second, so growth travels as the new
 * characters alone.
 */
export interface SnapshotPatch {
  fields?: Partial<Omit<CliConversationSnapshot, 'messages'>>
  /** Fields that are gone. */
  dropped?: string[]
  messages?: ChatMessage[]
  growth?: TextGrowth[]
  /** Every message's id in order; absent when new ones only followed the old. */
  order?: string[]
}

/** `next` extends `previous`: the added part. */
const added = (previous: string | undefined, next: string | undefined): string | null =>
  next !== undefined && next.startsWith(previous ?? '') ? next.slice((previous ?? '').length) : null

/** The change as growth, when nothing but the text grew. */
function growthOf(previous: ChatMessage, next: ChatMessage): TextGrowth | null {
  if (previous.role !== 'assistant' || next.role !== 'assistant') return null
  const keys = new Set([...Object.keys(previous), ...Object.keys(next)]) as Set<keyof typeof next>
  for (const key of keys) {
    if (key === 'content' || key === 'reasoning' || previous[key] === next[key]) continue
    // runtimes write the metadata anew with every token
    if (JSON.stringify(previous[key]) !== JSON.stringify(next[key])) return null
  }
  const content = added(previous.content, next.content)
  const reasoning = next.reasoning === previous.reasoning ? '' : added(previous.reasoning, next.reasoning)
  if (content === null || reasoning === null) return null
  return { id: next.id, ...(content && { content }), ...(reasoning && { reasoning }) }
}

/** What turns `previous` into `next`; `null` when nothing does. */
export function diffSnapshot(previous: CliConversationSnapshot, next: CliConversationSnapshot): SnapshotPatch | null {
  if (previous === next) return null
  const patch: SnapshotPatch = {}
  const before = previous as Record<string, unknown>
  const after = next as Record<string, unknown>
  const fields: Record<string, unknown> = {}
  for (const key of Object.keys(after)) {
    if (key !== 'messages' && after[key] !== undefined && after[key] !== before[key]) fields[key] = after[key]
  }
  const dropped = Object.keys(before).filter((key) => before[key] !== undefined && after[key] === undefined)
  if (Object.keys(fields).length > 0) patch.fields = fields
  if (dropped.length > 0) patch.dropped = dropped
  if (previous.messages !== next.messages) {
    const known = new Map(previous.messages.map((message) => [message.id, message]))
    const changed: ChatMessage[] = []
    const growth: TextGrowth[] = []
    for (const message of next.messages) {
      const old = known.get(message.id)
      if (old === message) continue
      const grown = old && growthOf(old, message)
      if (!grown) changed.push(message)
      else if (grown.content || grown.reasoning) growth.push(grown)
    }
    if (changed.length > 0) patch.messages = changed
    if (growth.length > 0) patch.growth = growth
    const kept = previous.messages.every((message, index) => next.messages[index]?.id === message.id)
    if (!kept) patch.order = next.messages.map((message) => message.id)
  }
  return Object.keys(patch).length > 0 ? patch : null
}

/** `snapshot` with the change in it. Messages it does not touch stay the same objects. */
export function applySnapshotPatch(snapshot: CliConversationSnapshot, patch: SnapshotPatch): CliConversationSnapshot {
  const next: Record<string, unknown> = { ...snapshot, ...patch.fields }
  for (const key of patch.dropped ?? []) delete next[key]
  if (patch.messages || patch.growth || patch.order) {
    const byId = new Map(snapshot.messages.map((message) => [message.id, message]))
    for (const message of patch.messages ?? []) byId.set(message.id, message)
    for (const { id, content = '', reasoning = '' } of patch.growth ?? []) {
      const message = byId.get(id)
      if (message?.role !== 'assistant') continue
      byId.set(id, {
        ...message,
        content: message.content + content,
        ...(reasoning && { reasoning: (message.reasoning ?? '') + reasoning }),
      })
    }
    // a map keeps the place of what it had, and puts new messages at the end
    next.messages = patch.order ? patch.order.flatMap((id) => byId.get(id) ?? []) : [...byId.values()]
  }
  return next as CliConversationSnapshot
}
