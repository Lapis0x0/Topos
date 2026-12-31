import type { ChatMessage } from '../../types/chat.ts'

import type { CliSessionRef, CliSubagentRef, CliSubagentTranscriptListener } from './types.ts'

export type ChatRuntimeToolAction = {
  conversation: CliSessionRef
  toolCallId: string
}

export type ChatRuntimeApprovalAction = ChatRuntimeToolAction & {
  allowForConversation?: boolean
}

export type ChatRuntimeQuestionAction = ChatRuntimeToolAction & {
  payload: unknown
}

export type ChatRuntimeActionResult = { kind: 'handled' } | { kind: 'stale' }

export type ChatRuntimeActions = {
  cancelRun(conversation: CliSessionRef): Promise<void>
  approveTool(action: ChatRuntimeApprovalAction): Promise<ChatRuntimeActionResult>
  rejectTool(action: ChatRuntimeToolAction): Promise<ChatRuntimeActionResult>
  abortTool(action: ChatRuntimeToolAction): Promise<ChatRuntimeActionResult>
  answerQuestion(action: ChatRuntimeQuestionAction): Promise<ChatRuntimeActionResult>
  cancelQuestion(action: ChatRuntimeToolAction): Promise<ChatRuntimeActionResult>
  readSubagent?(ref: CliSubagentRef): Promise<readonly ChatMessage[]>
  watchSubagent?(ref: CliSubagentRef, listener: CliSubagentTranscriptListener): Promise<() => void>
}
