import type { AgentMessage } from '@earendil-works/pi-agent-core'
import type { Api, Model, Models } from '@earendil-works/pi-ai'
import { contentText } from '@earendil-works/pi-ai'
import type { CompactionEntry, MessageEntry, Session } from './session.ts'
import { IDENTITY } from './identity.ts'

/** About how much of the end of the conversation stays word for word. */
const KEPT_TOKENS = 20_000
const TOOL_RESULT_CHARS = 2000

// pi-coding-agent's (MIT, Mario Zechner): its compaction is not part of the packages used here
const SYSTEM = `You are a context summarization assistant. Your task is to read a conversation between a user and an AI assistant, then produce a structured summary following the exact format specified.

Do NOT continue the conversation. Do NOT respond to any questions in the conversation. ONLY output the structured summary.`

const FORMAT = `Use this EXACT format:

## Goal
[What is the user trying to accomplish? Can be multiple items if the session covers different tasks.]

## Constraints & Preferences
- [Any constraints, preferences, or requirements mentioned by user, or "(none)"]

## Progress
### Done
- [x] [Completed tasks/changes]

### In Progress
- [ ] [Current work]

### Blocked
- [Issues preventing progress, if any]

## Key Decisions
- **[Decision]**: [Brief rationale]

## Next Steps
1. [Ordered list of what should happen next]

## Critical Context
- [Any data, examples, or references needed to continue, or "(none)"]

Keep each section concise. Preserve exact file paths, names, and error messages. Write it in the language of the conversation.`

const FIRST = `The messages above are a conversation to summarize. Create a structured context checkpoint summary that another LLM will use to continue the work.\n\n${FORMAT}`
const UPDATE = `The messages above are NEW conversation messages to incorporate into the existing summary in <previous-summary>. Preserve what it says, add what is new, move finished items to Done, and drop only what no longer matters.\n\n${FORMAT}`

/** Rough, and the same everywhere it is compared: Chinese takes about a token a character, English one for four. */
export function estimateTokens(text: string): number {
  const wide = text.match(/[\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uffef]/g)?.length ?? 0
  return Math.ceil(wide + (text.length - wide) / 4)
}

const sizeOf = (message: AgentMessage) => estimateTokens(transcript([message])) + 8

/**
 * Where the kept end begins: at a message of the person's, or at an answer
 * when one turn alone is longer than that. Never at a tool's result, which
 * would be left without its call. `null` when nothing can be taken away.
 */
export function findCut(entries: readonly MessageEntry[], keep: number): number | null {
  let size = 0
  let cut: number | null = null
  for (let index = entries.length - 1; index > 0; index--) {
    const { message } = entries[index]!
    size += sizeOf(message)
    if (size > keep && cut !== null) break
    if (message.role === 'user' || (message.role === 'assistant' && (size <= keep || cut === null))) cut = index
  }
  return cut
}

/** Summarize the older part of the session, all but about `keep` tokens of it. `null`: there was nothing to take away. */
export async function compactSession(
  session: Session,
  {
    models,
    model,
    signal,
    tokensBefore,
    keep = Math.min(KEPT_TOKENS, model.contextWindow / 4),
  }: { models: Models; model: Model<Api>; signal: AbortSignal; tokensBefore: number; keep?: number },
): Promise<CompactionEntry | null> {
  const last = session.entries.findLastIndex((entry) => entry.type === 'compaction')
  const previous = last < 0 ? null : (session.entries[last] as CompactionEntry)
  const start = previous
    ? previous.keptFrom === null
      ? last + 1
      : session.entries.findIndex((entry) => entry.id === previous.keptFrom)
    : 0
  const entries = session.entries.slice(start).filter((entry): entry is MessageEntry => entry.type === 'message')
  const cut = findCut(entries, keep)
  if (cut === null) return null
  // what does not fit the model is left out from the front: a summary of most of it beats none
  const room = Math.max(model.contextWindow - model.maxTokens - 8000, model.contextWindow / 2) * 2
  const text = transcript(entries.slice(0, cut).map(({ message }) => message)).slice(-room)
  const ask = previous ? `<previous-summary>\n${previous.summary}\n</previous-summary>\n\n${UPDATE}` : FIRST
  const answer = await models.completeSimple(
    model,
    {
      systemPrompt: SYSTEM,
      messages: [{ role: 'user', content: `<conversation>\n${text}\n</conversation>\n\n${ask}`, timestamp: Date.now() }],
    },
    { signal, identity: IDENTITY },
  )
  const summary = contentText(answer.content).trim()
  if (answer.stopReason === 'error' || answer.stopReason === 'aborted' || !summary) {
    throw new Error(answer.errorMessage ?? 'The conversation could not be summarized.')
  }
  const entry: CompactionEntry = { type: 'compaction', id: crypto.randomUUID(), summary, keptFrom: entries[cut]!.id, tokensBefore }
  await session.add(entry)
  return entry
}

/** The conversation as text, so that the model reads it rather than going on with it. */
function transcript(messages: readonly AgentMessage[]): string {
  return messages
    .flatMap((message) => {
      if (message.role === 'user') return [`[User]: ${contentText(message.content)}`]
      if (message.role === 'toolResult') {
        const text = contentText(message.content)
        return [`[Tool result]: ${text.length > TOOL_RESULT_CHARS ? `${text.slice(0, TOOL_RESULT_CHARS)}…` : text}`]
      }
      if (message.role !== 'assistant') return []
      const text = contentText(message.content)
      const calls = message.content.flatMap((part) => (part.type === 'toolCall' ? [`${part.name}(${JSON.stringify(part.arguments)})`] : []))
      return [...(text ? [`[Assistant]: ${text}`] : []), ...(calls.length ? [`[Assistant tool calls]: ${calls.join('; ')}`] : [])]
    })
    .join('\n\n')
}
