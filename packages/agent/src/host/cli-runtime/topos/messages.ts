import type { AgentMessage } from '@earendil-works/pi-agent-core'
import type { AssistantMessage, ToolResultMessage, Usage } from '@earendil-works/pi-ai'
import { contentText } from '@earendil-works/pi-ai'
import { createCliToolCallRequest } from '../../../core/cli-runtime/tool-call.ts'
import type { CliCompactionBoundary } from '../../../core/cli-runtime/types.ts'
import { validateAskUserQuestionArgs } from '../../../core/agent/ask-user-question.ts'
import { toolSwitch } from '../../../core/assistants/tools.ts'
import type { ChatAssistantMessage, ChatMessage, ChatToolMessage } from '../../../types/chat.ts'
import type { ContentPart } from '../../../types/llm/request.ts'
import type { ResponseUsage } from '../../../types/llm/response.ts'
import {
  type CliToolCallCapability,
  type FileChangeRows,
  type ToolCallRequest,
  type ToolCallResponse,
  ToolCallResponseStatus,
  type ToolEditSummary,
} from '../../../types/tool-call.types.ts'
import type { SessionEntry } from './session.ts'

/** What a tool's answer keeps for the chat. The model does not get it. */
export interface KeptDetails {
  fileChanges?: FileChangeRows[]
  editSummary?: ToolEditSummary
  /** The person said no, which is not the tool failing. */
  rejected?: boolean
  display?: string
}

const CAPABILITIES: Record<string, CliToolCallCapability> = { bash: 'command_execution', edit: 'file_change', ask: 'user_question' }

export const toolRequest = (id: string, name: string, input: unknown, fileChangeRows?: FileChangeRows[]): ToolCallRequest => {
  const known = CAPABILITIES[toolSwitch(name)]
  // a question that cannot be shown as one is a failed call like any other
  const capability = known === 'user_question' && !validateAskUserQuestionArgs(input).ok ? undefined : known
  return createCliToolCallRequest({
    id,
    input,
    metadata: { runtimeId: 'topos', eventType: 'tool', ...splitMcpName(name), ...(capability ? { capability } : {}) },
    ...(fileChangeRows ? { fileChangeRows } : {}),
  })
}

const splitMcpName = (name: string): { name: string; namespace?: string } => {
  const [, namespace, tool] = /^mcp__(.+?)__(.+)$/.exec(name) ?? []
  return tool ? { name: tool, namespace: namespace! } : { name }
}

export function toolResponse(text: string, isError: boolean, details: KeptDetails | undefined): ToolCallResponse {
  if (details?.rejected) return { status: ToolCallResponseStatus.Rejected }
  const shown = details?.display ?? text
  if (isError) return { status: ToolCallResponseStatus.Error, error: shown || 'The tool failed.' }
  return {
    status: ToolCallResponseStatus.Success,
    data: { type: 'text', text: shown, ...(details?.editSummary ? { metadata: { editSummary: details.editSummary } } : {}) },
  }
}

/** One answer of the model as the chat shows it. */
export function assistantMessage(id: string, message: AssistantMessage, streaming: boolean): ChatAssistantMessage {
  const reasoning = message.content.flatMap((part) => (part.type === 'thinking' && part.thinking ? [part.thinking] : [])).join('\n\n')
  const requests = message.content.flatMap((part) => (part.type === 'toolCall' ? [toolRequest(part.id, part.name, part.arguments)] : []))
  return {
    role: 'assistant',
    id,
    content: contentText(message.content),
    ...(reasoning ? { reasoning } : {}),
    ...(requests.length ? { toolCallRequests: requests } : {}),
    metadata: { generationState: streaming ? 'streaming' : message.stopReason === 'aborted' ? 'aborted' : 'completed' },
  }
}

/** The calls an answer makes are shown together, under the answer. */
export const toolMessageId = (assistantId: string) => `${assistantId}-tools`

export const toChatUsage = ({ input, output, cacheRead, cacheWrite }: Usage): ResponseUsage => ({
  // providers are told apart by what they count as input; here all of the prompt is
  prompt_tokens: input + cacheRead + cacheWrite,
  completion_tokens: output,
  total_tokens: input + cacheRead + cacheWrite + output,
  ...(cacheRead ? { cache_read_input_tokens: cacheRead } : {}),
  ...(cacheWrite ? { cache_creation_input_tokens: cacheWrite } : {}),
})

/** The conversation as it was, read back from the session. */
export function toChatHistory(entries: readonly SessionEntry[]): {
  messages: ChatMessage[]
  compactionBoundaries: CliCompactionBoundary[]
} {
  const messages: ChatMessage[] = []
  const compactionBoundaries: CliCompactionBoundary[] = []
  const results = new Map(
    entries.flatMap((entry) =>
      entry.type === 'message' && entry.message.role === 'toolResult' ? [[entry.message.toolCallId, entry.message] as const] : [],
    ),
  )
  for (const entry of entries) {
    if (entry.type === 'compaction') {
      compactionBoundaries.push({ id: entry.id, afterMessageId: messages.at(-1)?.id ?? null, preTokens: entry.tokensBefore })
      continue
    }
    const { id, message } = entry
    if (message.role === 'user') messages.push({ role: 'user', id, content: null, promptContent: promptContent(message), mentionables: [] })
    if (message.role !== 'assistant') continue
    messages.push(assistantMessage(id, message, false))
    const toolCalls = message.content.flatMap((part) => (part.type === 'toolCall' ? [settledCall(part, results.get(part.id))] : []))
    if (toolCalls.length) messages.push({ role: 'tool', id: toolMessageId(id), toolCalls })
    if (message.stopReason === 'error') {
      messages.push({
        role: 'assistant',
        id: `${id}-error`,
        content: '',
        metadata: { generationState: 'error', errorMessage: message.errorMessage ?? '' },
      })
    }
  }
  return { messages, compactionBoundaries }
}

function settledCall(
  call: { id: string; name: string; arguments: unknown },
  result: ToolResultMessage | undefined,
): ChatToolMessage['toolCalls'][number] {
  const details = result?.details as KeptDetails | undefined
  return {
    request: toolRequest(call.id, call.name, call.arguments, details?.fileChanges),
    response: result ? toolResponse(contentText(result.content), result.isError, details) : { status: ToolCallResponseStatus.Aborted },
  }
}

function promptContent(message: Extract<AgentMessage, { role: 'user' }>): string | ContentPart[] {
  if (typeof message.content === 'string') return message.content
  return message.content.map((part) =>
    part.type === 'text' ? part : { type: 'image_url', image_url: { url: `data:${part.mimeType};base64,${part.data}` } },
  )
}

const DATA_URL = /^data:([^;,]+)(?:;[^,]*)?;base64,(.+)$/s

/** What the person sent, as pi takes it. */
export function toUserContent(content: string | ContentPart[]): Extract<AgentMessage, { role: 'user' }>['content'] {
  if (typeof content === 'string') return content
  return content.map((part) => {
    if (part.type === 'text') return part
    if (part.type === 'document') return { type: 'text', text: `[Attachment: ${part.name}]` }
    const [, mimeType, data] = DATA_URL.exec(part.image_url.url) ?? []
    return data ? { type: 'image', data, mimeType: mimeType! } : { type: 'text', text: `[Image: ${part.image_url.url}]` }
  })
}
