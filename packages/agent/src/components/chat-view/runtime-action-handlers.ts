import type { ChatRuntimeActions, CliSessionRef } from '../../core/cli-runtime/index.ts'

type RuntimeToolActionTarget = {
  actions: ChatRuntimeActions
  conversation: CliSessionRef
  toolCallId: string
}

export async function handleRuntimeToolApproval({
  actions,
  conversation,
  toolCallId,
  allowForConversation = false,
  onStale,
}: RuntimeToolActionTarget & {
  allowForConversation?: boolean
  onStale?: () => void
}): Promise<void> {
  const result = await actions.approveTool({
    conversation,
    toolCallId,
    allowForConversation,
  })
  if (result.kind === 'stale') onStale?.()
}

export async function handleRuntimeToolRejection({
  actions,
  conversation,
  toolCallId,
  onStale,
}: RuntimeToolActionTarget & { onStale?: () => void }): Promise<void> {
  const result = await actions.rejectTool({ conversation, toolCallId })
  if (result.kind === 'stale') onStale?.()
}

export async function handleRuntimeToolAbort({
  actions,
  conversation,
  toolCallId,
  onStale,
}: RuntimeToolActionTarget & { onStale?: () => void }): Promise<void> {
  const result = await actions.abortTool({ conversation, toolCallId })
  if (result.kind === 'stale') onStale?.()
}
