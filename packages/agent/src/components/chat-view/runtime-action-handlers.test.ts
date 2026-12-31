import { describe, it, expect, vi, type Mocked } from 'vitest'
import type { ChatRuntimeActions } from '../../core/cli-runtime/index.ts'

import { handleRuntimeToolAbort, handleRuntimeToolApproval, handleRuntimeToolRejection } from './runtime-action-handlers.ts'

const conversation = {
  runtimeId: 'codex',
  nativeSessionId: 'session-1',
} as const

const createActions = (): Mocked<ChatRuntimeActions> =>
  ({
    cancelRun: vi.fn(async () => undefined),
    approveTool: vi.fn(async () => ({ kind: 'handled' })),
    rejectTool: vi.fn(async () => ({ kind: 'handled' })),
    abortTool: vi.fn(async () => ({ kind: 'handled' })),
    answerQuestion: vi.fn(async () => ({ kind: 'handled' })),
    cancelQuestion: vi.fn(async () => ({ kind: 'handled' })),
  }) as unknown as Mocked<ChatRuntimeActions>

describe('runtime action handlers', () => {
  it('passes conversation-wide approval through the runtime contract', async () => {
    const actions = createActions()

    await handleRuntimeToolApproval({
      actions,
      conversation,
      toolCallId: 'tool-1',
      allowForConversation: true,
    })

    expect(actions.approveTool.mock.calls).toEqual([
      [
        {
          conversation,
          toolCallId: 'tool-1',
          allowForConversation: true,
        },
      ],
    ])
  })

  it('keeps stale reject and abort fallbacks at the UI boundary', async () => {
    const actions = createActions()
    actions.rejectTool.mockResolvedValue({ kind: 'stale' })
    actions.abortTool.mockResolvedValue({ kind: 'stale' })
    const onRejectStale = vi.fn()
    const onAbortStale = vi.fn()

    await handleRuntimeToolRejection({
      actions,
      conversation,
      toolCallId: 'tool-1',
      onStale: onRejectStale,
    })
    await handleRuntimeToolAbort({
      actions,
      conversation,
      toolCallId: 'tool-2',
      onStale: onAbortStale,
    })

    expect(onRejectStale).toHaveBeenCalledTimes(1)
    expect(onAbortStale).toHaveBeenCalledTimes(1)
  })
})
