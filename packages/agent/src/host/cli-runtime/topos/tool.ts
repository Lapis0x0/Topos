import type { AgentTool, AgentToolResult } from '@earendil-works/pi-agent-core'
import type { RecordedEdit } from '../../../core/cli-runtime/cli-host.ts'
import type { FileChangeRows } from '../../../types/tool-call.types.ts'

/** What a call is about, for the person's agreement. */
export interface CallScope {
  /** What "allow for this conversation" agrees to: every later call of the same grant. */
  grant: string
  /** It reaches what is not the vault's. */
  outside?: boolean
}

export interface ToolDetails {
  edits?: RecordedEdit[]
  /** Shown to the person in place of what the model reads. */
  display?: string
}

/** A tool of the agent that comes with Topos. */
export interface ToposTool extends Omit<AgentTool, 'execute' | 'label'> {
  /** It only looks. A tool that does not say so counts as one that changes things. */
  onlyLooks?: true
  /** The grant is the tool's name when left out. */
  scope?(input: Record<string, unknown>): CallScope | Promise<CallScope>
  /** What a file tool would change, for the person to look at before agreeing. */
  preview?(input: Record<string, unknown>): Promise<FileChangeRows | null>
  run(input: Record<string, unknown>, signal: AbortSignal, callId: string): Promise<AgentToolResult<ToolDetails>>
}

export const textResult = (text: string, details: ToolDetails = {}): AgentToolResult<ToolDetails> => ({
  content: [{ type: 'text', text }],
  details,
})

export const toAgentTool = (tool: ToposTool): AgentTool => ({
  name: tool.name,
  label: tool.name,
  description: tool.description,
  parameters: tool.parameters,
  // calls that only look may run side by side; one that changes things waits its turn
  executionMode: tool.executionMode ?? (tool.onlyLooks ? 'parallel' : 'sequential'),
  execute: (callId, input, signal) => tool.run(input as Record<string, unknown>, signal ?? new AbortController().signal, callId),
})
