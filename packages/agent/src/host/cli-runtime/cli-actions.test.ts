import { describe, it, expect, beforeEach, vi, type Mocked } from 'vitest'
import { type ToolCallResponse, ToolCallResponseStatus } from '../../types/tool-call.types.ts'

import { createCliChatRuntimeActions } from './cli-actions.ts'
import type { CliRuntime } from '../../core/cli-runtime/types.ts'

const settleToolCard = vi.fn()

beforeEach(() => {
  settleToolCard.mockClear()
})

const conversation = {
  runtimeId: 'codex',
  nativeSessionId: 'session-1',
} as const

const createRuntime = (): Mocked<CliRuntime> =>
  ({
    runtimeId: 'codex',
    listSessions: vi.fn(async () => []),
    openSession: vi.fn(),
    ensureReady: vi.fn(),
    sendTurn: vi.fn(),
    cancel: vi.fn(async () => undefined),
    respondApproval: vi.fn(async (): Promise<ToolCallResponse | null> => ({
      status: ToolCallResponseStatus.Running,
    })),
    respondQuestion: vi.fn(async (): Promise<ToolCallResponse | null> => ({
      status: ToolCallResponseStatus.Running,
    })),
    subscribe: vi.fn(() => () => undefined),
    dispose: vi.fn(),
  }) as unknown as Mocked<CliRuntime>

describe('createCliChatRuntimeActions', () => {
  it('maps tool approvals and rejection to the provider runtime', async () => {
    const runtime = createRuntime()
    const actions = createCliChatRuntimeActions(() => ({
      runtime,
      settleToolCard,
    }))

    await expect(actions.approveTool({ conversation, toolCallId: 'approval-1' })).resolves.toEqual({ kind: 'handled' })
    await expect(
      actions.approveTool({
        conversation,
        toolCallId: 'approval-2',
        allowForConversation: true,
      }),
    ).resolves.toEqual({ kind: 'handled' })
    await expect(actions.rejectTool({ conversation, toolCallId: 'approval-3' })).resolves.toEqual({ kind: 'handled' })

    expect(runtime.respondApproval.mock.calls).toEqual([
      [{ requestId: 'approval-1', decision: 'approve_once' }],
      [{ requestId: 'approval-2', decision: 'approve_for_session' }],
      [{ requestId: 'approval-3', decision: 'reject' }],
    ])
  })

  it('settles the answered card in the host, whatever the runtime does', async () => {
    // This is the guarantee that used to be re-implemented in every adapter:
    // answering takes the buttons away here, on the click, for all of them.
    const runtime = createRuntime()
    runtime.respondApproval.mockResolvedValueOnce({
      status: ToolCallResponseStatus.Rejected,
    })
    const actions = createCliChatRuntimeActions(() => ({
      runtime,
      settleToolCard,
    }))

    await actions.rejectTool({ conversation, toolCallId: 'approval-1' })
    await actions.answerQuestion({
      conversation,
      toolCallId: 'question-1',
      payload: { type: 'user_answers', answers: [] },
    })

    expect(settleToolCard.mock.calls).toEqual([
      ['approval-1', { status: ToolCallResponseStatus.Rejected }],
      ['question-1', { status: ToolCallResponseStatus.Running }],
    ])
  })

  it('leaves the card untouched when the request is already stale', async () => {
    const runtime = createRuntime()
    runtime.respondApproval.mockResolvedValueOnce(null)
    const actions = createCliChatRuntimeActions(() => ({
      runtime,
      settleToolCard,
    }))

    await expect(actions.approveTool({ conversation, toolCallId: 'gone' })).resolves.toEqual({ kind: 'stale' })
    expect(settleToolCard).not.toHaveBeenCalled()
  })

  it('reports stale provider requests without treating them as success', async () => {
    const runtime = createRuntime()
    runtime.respondApproval.mockResolvedValueOnce(null)
    runtime.respondQuestion.mockResolvedValueOnce(null)
    const actions = createCliChatRuntimeActions(() => ({
      runtime,
      settleToolCard,
    }))

    await expect(actions.rejectTool({ conversation, toolCallId: 'stale-approval' })).resolves.toEqual({ kind: 'stale' })
    await expect(
      actions.answerQuestion({
        conversation,
        toolCallId: 'stale-question',
        payload: { type: 'user_answers', answers: [] },
      }),
    ).resolves.toEqual({ kind: 'stale' })
  })

  it('answers questions and cancels an accepted question by ending the turn', async () => {
    const runtime = createRuntime()
    const actions = createCliChatRuntimeActions(() => ({
      runtime,
      settleToolCard,
    }))
    const payload = { type: 'user_answers', answers: [] }

    await expect(
      actions.answerQuestion({
        conversation,
        toolCallId: 'question-1',
        payload,
      }),
    ).resolves.toEqual({ kind: 'handled' })
    await expect(actions.cancelQuestion({ conversation, toolCallId: 'question-2' })).resolves.toEqual({ kind: 'handled' })

    expect(runtime.respondQuestion.mock.calls).toEqual([
      [{ requestId: 'question-1', answer: payload }],
      [{ requestId: 'question-2', answer: null }],
    ])
    expect(runtime.cancel.mock.calls).toHaveLength(1)
  })

  it('uses runtime cancellation for run and tool aborts', async () => {
    const runtime = createRuntime()
    const actions = createCliChatRuntimeActions(() => ({
      runtime,
      settleToolCard,
    }))

    await actions.cancelRun(conversation)
    await expect(actions.abortTool({ conversation, toolCallId: 'tool-1' })).resolves.toEqual({ kind: 'handled' })

    expect(runtime.cancel.mock.calls).toHaveLength(2)
  })

  it('rejects unavailable conversations', async () => {
    const actions = createCliChatRuntimeActions(() => undefined)

    await expect(actions.cancelRun(conversation)).rejects.toThrow('codex CLI runtime is not available')
  })
})
