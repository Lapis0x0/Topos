import type { BeforeToolCallContext, BeforeToolCallResult } from '@earendil-works/pi-agent-core'
import type { CliApprovalDecision, CliPermissionProfileUpdate } from '../../../core/cli-runtime/types.ts'
import type { ToposTool } from './tool.ts'

export interface ToolCall {
  id: string
  name: string
  input: Record<string, unknown>
}

/**
 * `free`: runs in every mode. `ask`: once the person agrees, in every mode.
 * `change`: the same, and in Ask mode not at all. Agent (YOLO) runs them all.
 */
type Access = 'free' | 'ask' | 'change'

/** Asks the person about a call; answers once they decided, or `null` when the run was stopped. */
export type AskPerson = (call: ToolCall, signal: AbortSignal | undefined) => Promise<CliApprovalDecision | null>

export const ASK_MODE =
  'You are in Ask mode, which only looks: nothing may be changed and no command may run. Answer with what you can read, and if the change is needed, tell the user to switch to Agent mode.'

/**
 * Decides about every tool call before it runs, in the mode the conversation
 * is in at that moment. It knows nothing of particular tools: what a tool does
 * not declare harmless is not, whoever brought it and whatever it is called.
 */
export class ToolGate {
  profile: CliPermissionProfileUpdate = { mode: 'ask', yoloEnabled: false }
  private readonly granted = new Set<string>()

  constructor(
    private readonly find: (name: string) => ToposTool | undefined,
    private readonly ask: AskPerson,
  ) {}

  readonly check = async ({ toolCall, args }: BeforeToolCallContext, signal?: AbortSignal): Promise<BeforeToolCallResult | undefined> => {
    const input = args as Record<string, unknown>
    const { access, grant } = await this.accessOf(toolCall.name, input)
    const verdict = this.verdict(access, grant)
    if (verdict === 'run') return undefined
    if (verdict === 'refuse') return { block: true, reason: ASK_MODE }
    const decision = await this.ask({ id: toolCall.id, name: toolCall.name, input }, signal)
    if (decision === null) return { block: true, reason: 'The run was stopped.' }
    if (decision === 'reject')
      return { block: true, reason: 'The user rejected this call. Do not try it again another way; ask them how to go on.' }
    if (decision === 'approve_for_session') this.granted.add(grant)
    // the mode may have become Ask while the question was open
    return this.verdict(access, grant) === 'refuse' ? { block: true, reason: ASK_MODE } : undefined
  }

  private async accessOf(name: string, input: Record<string, unknown>): Promise<{ access: Access; grant: string }> {
    const tool = this.find(name)
    const { grant, outside } = (await tool?.scope?.(input)) ?? { grant: name }
    return { grant, access: !tool?.onlyLooks ? 'change' : outside ? 'ask' : 'free' }
  }

  private verdict(access: Access, grant: string): 'run' | 'ask' | 'refuse' {
    if (access === 'free') return 'run'
    if (this.profile.mode === 'ask' && access === 'change') return 'refuse'
    if (this.profile.mode === 'agent' && this.profile.yoloEnabled) return 'run'
    return this.granted.has(grant) ? 'run' : 'ask'
  }
}
