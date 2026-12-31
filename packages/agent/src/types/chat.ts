import { type SerializedEditorState } from 'lexical'

import { type ChatModel } from './chat-model.types.ts'
import { type ContentPart } from './llm/request.ts'
import { type ProviderMetadata, type ResponseUsage } from './llm/response.ts'
import { type Mentionable, type SerializedMentionable } from './mentionable.ts'
import { type ToolCallRequest, type ToolCallResponse } from './tool-call.types.ts'

export type PromptSnapshotRef = {
  hash: string
}

export type ChatSelectedSkill = {
  /**
   * Canonical skill name (the frontmatter `name`, trim-only, case-sensitive).
   * Also the identity used to dedupe and to re-resolve the skill on continue.
   */
  name: string
  description: string
  path: string
}

export type ChatConversationCompaction = {
  anchorMessageId: string
  summary: string
  compactedAt: number
  triggerToolCallId?: string
  /**
   * First message kept verbatim after this compaction, when that is not the
   * one right after the anchor. Forced compaction anchors on the latest
   * message (where the chat shows it happening) yet keeps the working state
   * leading up to it — the latest assistant turn, or the user message that
   * opened the run.
   */
  retainedFromMessageId?: string
  summaryModelId?: string
  estimatedNextContextTokens?: number
  compactedMessageCount?: number
  estimatedTokensSaved?: number
  /**
   * Full schemas for on-demand tools that have already been disclosed via
   * `load_tool_schemas` before compaction. Persisted so that — after compaction
   * discards the original `load_tool_schemas` results — the request builder can
   * re-inject them at the head of the message stream and the model can keep
   * calling those tools without re-running `load_tool_schemas`.
   *
   * Schemas exceeding the size protector are intentionally dropped: in that
   * case the tool reverts to the standard on-demand path (model must call
   * `load_tool_schemas` again). The injected prompt tells the model this.
   *
   * This is also the sole record of *what* has been disclosed. A parallel list
   * of names would outlive the schemas the size protector drops, and the
   * gateway's "schema was loaded first" gate would then wave through a call
   * whose schema is no longer anywhere in context.
   */
  loadedDeferredToolSchemas?: Array<{
    name: string
    description: string
    parameters: unknown
  }>
}

export type ChatConversationCompactionState = ChatConversationCompaction[]

export type ChatConversationCompactionLike = ChatConversationCompaction | ChatConversationCompactionState

export const normalizeChatConversationCompactionState = (
  compaction: ChatConversationCompactionLike | null | undefined,
): ChatConversationCompactionState => {
  if (!compaction) {
    return []
  }

  return Array.isArray(compaction) ? [...compaction] : [compaction]
}

/**
 * Index of the first message a compaction keeps verbatim, or null when its
 * anchor is not in `messages`.
 */
export const getCompactionRetainedStartIndex = (
  messages: readonly { id: string; role: string }[],
  compaction: ChatConversationCompaction,
): number | null => {
  const anchorIndex = messages.findIndex((message) => message.id === compaction.anchorMessageId)
  if (anchorIndex === -1) {
    return null
  }
  if (compaction.retainedFromMessageId) {
    const retainedIndex = messages.findIndex((message) => message.id === compaction.retainedFromMessageId)
    if (retainedIndex !== -1 && retainedIndex <= anchorIndex) {
      return retainedIndex
    }
  }
  if (compaction.triggerToolCallId) {
    return anchorIndex > 0 && messages[anchorIndex - 1]?.role === 'assistant' ? anchorIndex - 1 : anchorIndex
  }
  return anchorIndex + 1
}

export const getLatestChatConversationCompaction = (
  compaction: ChatConversationCompactionLike | null | undefined,
): ChatConversationCompaction | null => {
  const normalized = normalizeChatConversationCompactionState(compaction)
  return normalized.at(-1) ?? null
}

export type ChatUserMessage = {
  role: 'user'
  content: SerializedEditorState | null
  promptContent: string | ContentPart[] | null
  snapshotRef?: PromptSnapshotRef
  id: string
  mentionables: Mentionable[]
  selectedSkills?: ChatSelectedSkill[]
  selectedModelIds?: string[]
  reasoningLevel?: string
  /**
   * 该消息「作为新用户回合进入对话」那一刻固定下来的当前时间串(如
   * `2026-05-30 14:53 (Friday, UTC+8)`)。请求组装时以纯函数前缀注入,
   * 固定后永不改写,故不破坏前缀缓存。旧对话无此字段 → 不注入。
   */
  timeContext?: string
  /**
   * The user's surroundings (current file, open web page, Quick Ask's editor
   * snapshot) rendered once, when the message enters the conversation, and
   * sent after its content on every later request. Undefined until stamped;
   * an empty array means it was stamped with nothing to say.
   */
  injectedContext?: InjectedContextPart[]
  /**
   * Sent while the agent was still working and handed to it mid-turn, so it
   * steers the turn already under way instead of opening a new one.
   */
  deliveredMidTurn?: true
}
/** An image is kept by vault path and read when the request is built. */
export type InjectedContextPart = { type: 'text'; text: string } | { type: 'image'; path: string }
/**
 * Structured provider failure kept alongside `errorMessage` so the error card
 * can classify the failure and show the raw body on demand. `responseBody` is
 * truncated at capture time because it is persisted with the conversation.
 */
export type ChatErrorDetail = {
  providerId?: string
  status?: number
  responseBody?: string
}

export type ChatAssistantMessage = {
  role: 'assistant'
  content: string
  reasoning?: string
  toolCallRequests?: ToolCallRequest[]
  id: string
  metadata?: {
    usage?: ResponseUsage
    model?: ChatModel // TODO: migrate legacy data to new model type
    durationMs?: number
    reasoningDurationMs?: number
    generationState?: 'streaming' | 'completed' | 'aborted' | 'error'
    errorMessage?: string
    errorDetail?: ChatErrorDetail
    /**
     * Set while the provider has turned the request away (rate limit,
     * overload) before any output and the turn is waiting to send it again;
     * cleared once the answer starts or the turn ends.
     */
    autoRetry?: { attempt: number; maxAttempts: number }
    providerMetadata?: ProviderMetadata
    sourceUserMessageId?: string
    /** CLI child activity owner; omitted for foreground assistant messages. */
    cliSubagentParentCallId?: string
  }
}
export type ChatToolMessage = {
  role: 'tool'
  id: string
  toolCalls: {
    request: ToolCallRequest
    response: ToolCallResponse
  }[]
  metadata?: {
    sourceUserMessageId?: string
  }
}

export type ChatMessage = ChatUserMessage | ChatAssistantMessage | ChatToolMessage

export type AssistantToolMessageGroup = (ChatAssistantMessage | ChatToolMessage)[]

export type SerializedChatUserMessage = Omit<ChatUserMessage, 'mentionables'> & { mentionables: SerializedMentionable[] }
