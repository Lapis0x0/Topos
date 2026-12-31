import type { CliRuntimeRunState } from '../cli-runtime/types.ts'

/** How the run of one conversation stands, for lists and the input box. */
export interface AgentConversationRunSummary {
  conversationId: string
  status: 'idle' | 'running' | 'completed' | 'aborted' | 'error'
  isRunning: boolean
  /** Running, or waiting for the person. */
  isActive: boolean
  /** Waiting for an approval or an answer. */
  isWaitingApproval: boolean
  /** Waiting for an answer to a question. */
  isWaitingUserInput: boolean
}

const ACTIVE: ReadonlySet<CliRuntimeRunState> = new Set(['running', 'waiting_for_approval', 'waiting_for_user'])

export function buildRunSummary({
  conversationId,
  runState,
}: {
  conversationId: string
  runState: CliRuntimeRunState
}): AgentConversationRunSummary {
  const isActive = ACTIVE.has(runState)
  return {
    conversationId,
    status: isActive ? 'running' : (runState as AgentConversationRunSummary['status']),
    isRunning: runState === 'running',
    isActive,
    isWaitingApproval: runState === 'waiting_for_approval' || runState === 'waiting_for_user',
    isWaitingUserInput: runState === 'waiting_for_user',
  }
}
