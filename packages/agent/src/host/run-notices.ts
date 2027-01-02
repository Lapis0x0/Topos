import type { CliConversationRunSummary } from '../core/cli-runtime/conversation.ts'
import type { CliRuntimeRunState } from '../core/cli-runtime/types.ts'
import type { AgentNotice } from '../shared/remote.ts'

/**
 * What there is to tell the person, from one list of the conversations at work
 * to the next. A run that was stopped is not told: the person stopped it.
 */
export function runNotices(
  stateOf: (conversationId: string) => CliRuntimeRunState | undefined,
): (runs: readonly CliConversationRunSummary[]) => AgentNotice[] {
  let before = new Map<string, CliRuntimeRunState>()
  let count = 0
  const started = Date.now()
  return (runs) => {
    const now = new Map(runs.map((run) => [run.conversationId, run.runState as CliRuntimeRunState]))
    const notices: AgentNotice[] = []
    const tell = (conversationId: string, kind: AgentNotice['kind']) => notices.push({ conversationId, kind, key: `${started}:${++count}` })
    for (const [id, state] of now) {
      if (state !== 'running' && before.get(id) !== state) tell(id, 'approval')
    }
    for (const id of before.keys()) {
      if (now.has(id)) continue
      const end = stateOf(id)
      if (end === 'completed' || end === 'error') tell(id, end)
    }
    before = now
    return notices
  }
}
