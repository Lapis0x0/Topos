import { describe, it, expect, beforeEach, vi, type MockedFunction } from 'vitest'
vi.mock('react', async () => {
  const actual = await vi.importActual<typeof ReactModule>('react')

  return {
    ...actual,
    useLayoutEffect: actual.useEffect,
  }
})

vi.mock('../../contexts/language-context.tsx', () => ({
  useLanguage: () => ({
    t: (_key: string, fallback?: string) => fallback ?? '',
  }),
}))

vi.mock('./AssistantEditSummary.tsx', () => ({
  __esModule: true,
  default: () => null,
  renderDeltaPair: (added: number, removed: number) => `+${added} -${removed}`,
}))
vi.mock('./AssistantMessageContent.tsx', () => ({
  __esModule: true,
  default: () => null,
}))
vi.mock('./AssistantMessageReasoning.tsx', () => ({
  __esModule: true,
  default: vi.fn(() => null),
}))
vi.mock('./AssistantToolMessageGroupActions.tsx', () => ({
  __esModule: true,
  default: vi.fn(() => null),
}))
vi.mock('./LLMResponseInlineInfo.tsx', () => ({
  __esModule: true,
  default: () => null,
}))
vi.mock('./ToolMessage.tsx', () => ({
  __esModule: true,
  default: () => null,
}))

import type * as ReactModule from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import type { ChatAssistantMessage, ChatToolMessage } from '../../types/chat.ts'
import { ToolCallResponseStatus } from '../../types/tool-call.types.ts'

import AssistantMessageReasoning from './AssistantMessageReasoning.tsx'
import AssistantToolMessageGroupActions from './AssistantToolMessageGroupActions.tsx'
import AssistantToolMessageGroupItem from './AssistantToolMessageGroupItem.tsx'

const mockedAssistantMessageReasoning = AssistantMessageReasoning as MockedFunction<typeof AssistantMessageReasoning>

const mockedAssistantToolMessageGroupActions = AssistantToolMessageGroupActions as MockedFunction<typeof AssistantToolMessageGroupActions>

// 摘要行把数字拆成了独立节点（换 key 重挂来重播落位动画），所以 HTML 里
// 「Read 2 file(s)」是被 span 切开的。检查文案的断言一律看去掉标签后的文本，
// 检查类名和属性的仍然看原始 HTML。
const summaryText = (html: string) => html.replace(/<[^>]*>/g, '')

describe('AssistantToolMessageGroupItem', () => {
  beforeEach(() => {
    mockedAssistantToolMessageGroupActions.mockClear()
  })

  it('renders an assistant error card even when the message has no content', () => {
    const assistantMessage: ChatAssistantMessage = {
      role: 'assistant',
      id: 'assistant-1',
      content: '',
      metadata: {
        generationState: 'error',
        errorMessage: '400 Reasoning is mandatory for this endpoint.',
      },
    }

    const html = renderToStaticMarkup(
      <AssistantToolMessageGroupItem
        messages={[assistantMessage]}
        conversationId="conversation-1"
        onRetryGroup={() => {}}
        onQuoteAssistantSelection={() => {}}
        onOpenEditSummaryFile={() => {}}
      />,
    )

    expect(html).toContain('本次回复生成失败')
    expect(html).toContain('400 Reasoning is mandatory for this endpoint.')
  })

  it('explains a dropped connection in the headline', () => {
    const assistantMessage: ChatAssistantMessage = {
      role: 'assistant',
      id: 'assistant-disconnected',
      content: '',
      metadata: {
        generationState: 'error',
        errorMessage: 'socket hang up',
      },
    }

    const html = renderToStaticMarkup(
      <AssistantToolMessageGroupItem
        messages={[assistantMessage]}
        conversationId="conversation-1"
        onRetryGroup={() => {}}
        onQuoteAssistantSelection={() => {}}
        onOpenEditSummaryFile={() => {}}
      />,
    )

    // The headline explains the failure; the provider's own wording stays as
    // the description instead of being replaced by ours.
    expect(html).toContain('The response stream was interrupted. Check your network stability or retry.')
    expect(html).toContain('socket hang up')
  })

  it('enables retry action when the assistant group can be traced to a user message', () => {
    const assistantMessage: ChatAssistantMessage = {
      role: 'assistant',
      id: 'assistant-1',
      content: 'hello',
      metadata: {
        generationState: 'completed',
        sourceUserMessageId: 'user-1',
      },
    }

    renderToStaticMarkup(
      <AssistantToolMessageGroupItem
        messages={[assistantMessage]}
        conversationId="conversation-1"
        showRetryAction={true}
        onRetryGroup={() => {}}
        onQuoteAssistantSelection={() => {}}
        onOpenEditSummaryFile={() => {}}
      />,
    )

    expect(mockedAssistantToolMessageGroupActions.mock.calls.at(-1)?.[0]).toEqual(
      expect.objectContaining({
        showRetry: true,
        onRetry: expect.any(Function),
      }),
    )
  })

  it('still shows retry action when the assistant group has no source user message', () => {
    const assistantMessage: ChatAssistantMessage = {
      role: 'assistant',
      id: 'assistant-1',
      content: 'hello',
      metadata: {
        generationState: 'completed',
      },
    }

    renderToStaticMarkup(
      <AssistantToolMessageGroupItem
        messages={[assistantMessage]}
        conversationId="conversation-1"
        showRetryAction={true}
        onRetryGroup={() => {}}
        onQuoteAssistantSelection={() => {}}
        onOpenEditSummaryFile={() => {}}
      />,
    )

    expect(mockedAssistantToolMessageGroupActions.mock.calls.at(-1)?.[0]).toEqual(
      expect.objectContaining({
        showRetry: true,
        onRetry: expect.any(Function),
      }),
    )
  })

  it('hides the footer while the turn is still running', () => {
    const assistantMessage: ChatAssistantMessage = {
      role: 'assistant',
      id: 'assistant-1',
      content: 'tool calls are complete',
      metadata: {
        generationState: 'completed',
        sourceUserMessageId: 'user-1',
      },
    }

    const html = renderToStaticMarkup(
      <AssistantToolMessageGroupItem
        messages={[assistantMessage]}
        conversationId="conversation-1"
        turn={{ isEnd: true, messages: [], runState: 'streaming' }}
        showRetryAction={true}
        onRetryGroup={() => {}}
        onQuoteAssistantSelection={() => {}}
        onOpenEditSummaryFile={() => {}}
      />,
    )

    expect(html).not.toContain('topos-agent-assistant-message-footer')
    expect(mockedAssistantToolMessageGroupActions).not.toHaveBeenCalled()
  })

  it('shows the footer only on the slice that ends its turn', () => {
    const assistantMessage: ChatAssistantMessage = {
      role: 'assistant',
      id: 'assistant-1',
      content: 'first part of a turn that goes on below',
      metadata: { generationState: 'completed', sourceUserMessageId: 'user-1' },
    }
    const render = (isEnd: boolean) =>
      renderToStaticMarkup(
        <AssistantToolMessageGroupItem
          messages={[assistantMessage]}
          conversationId="conversation-1"
          turn={{ isEnd, messages: [assistantMessage], runState: 'settled' }}
          onRetryGroup={() => {}}
          onQuoteAssistantSelection={() => {}}
          onOpenEditSummaryFile={() => {}}
        />,
      )

    expect(render(false)).not.toContain('topos-agent-assistant-message-footer')
    expect(render(true)).toContain('topos-agent-assistant-message-footer')
  })

  describe('tool run collapsing', () => {
    const baseProps = {
      conversationId: 'conversation-1',
      onRetryGroup: () => {},
      onQuoteAssistantSelection: () => {},
      onOpenEditSummaryFile: () => {},
    }

    const buildToolMessage = (
      id: string,
      calls: {
        name: string
        // Only the field-free response statuses; ones like Error carry
        // required payload fields this fixture never builds.
        status?: ToolCallResponseStatus.PendingApproval | ToolCallResponseStatus.Running | ToolCallResponseStatus.AwaitingUserInput
        cliCapability?: 'command_execution' | 'file_change'
        /** Path this call reports as edited, as a real edit tool would. */
        editedPath?: string
      }[],
    ): ChatToolMessage => ({
      role: 'tool',
      id,
      toolCalls: calls.map((call, index) => ({
        request: {
          id: `${id}-call-${index}`,
          name: call.name,
          metadata: {
            cliToolCall: {
              runtimeId: 'codex' as const,
              eventType: 'test',
              name: call.name,
              ...(call.cliCapability ? { capability: call.cliCapability } : {}),
            },
          },
        },
        response: call.status
          ? { status: call.status }
          : {
              status: ToolCallResponseStatus.Success,
              data: {
                type: 'text',
                text: 'ok',
                ...(call.editedPath
                  ? {
                      metadata: {
                        editSummary: {
                          files: [
                            {
                              path: call.editedPath,
                              addedLines: 1,
                              removedLines: 0,
                              operation: 'edit' as const,
                              undoStatus: 'unavailable' as const,
                            },
                          ],
                          totalFiles: 1,
                          totalAddedLines: 1,
                          totalRemovedLines: 0,
                          undoStatus: 'unavailable' as const,
                        },
                      },
                    }
                  : {}),
              },
            },
      })),
    })

    const hiddenAssistantMessage: ChatAssistantMessage = {
      role: 'assistant',
      id: 'assistant-hidden',
      content: '',
      metadata: { generationState: 'completed' },
    }

    const finalAssistantMessage: ChatAssistantMessage = {
      role: 'assistant',
      id: 'assistant-final',
      content: 'all done',
      metadata: { generationState: 'completed' },
    }

    it('collapses a settled tool run into a summary line', () => {
      const html = renderToStaticMarkup(
        <AssistantToolMessageGroupItem
          {...baseProps}
          messages={[
            hiddenAssistantMessage,
            buildToolMessage('tool-1', [{ name: 'read' }, { name: 'read' }, { name: 'bash' }]),
            finalAssistantMessage,
          ]}
        />,
      )

      expect(html).toContain('topos-agent-tool-run-summary')
      expect(summaryText(html)).toContain('Read 2 file(s)')
      expect(summaryText(html)).toContain('Ran 1 command(s)')
      expect(html).toContain('aria-expanded="false"')
      // 段已落定，不该还挂着跳动点。
      expect(html).not.toContain('is-active')
    })

    it('folds interleaved thinking-only messages into the run without counting them', () => {
      const reasoningOnlyMessage: ChatAssistantMessage = {
        role: 'assistant',
        id: 'assistant-reasoning',
        content: '',
        reasoning: 'let me look around first',
        metadata: { generationState: 'completed' },
      }

      const html = renderToStaticMarkup(
        <AssistantToolMessageGroupItem
          {...baseProps}
          messages={[reasoningOnlyMessage, buildToolMessage('tool-1', [{ name: 'read' }, { name: 'web_search' }]), finalAssistantMessage]}
        />,
      )

      // The thinking block is folded into the run but does not count as a
      // tool call toward the two-call threshold.
      expect(html).toContain('topos-agent-tool-run-summary')
      expect(summaryText(html)).toContain('Read 1 file(s)')
      expect(summaryText(html)).toContain('1 web lookup(s)')
    })

    it('folds the answer message thinking block into the preceding collapsed run', () => {
      mockedAssistantMessageReasoning.mockClear()
      const finalWithReasoning: ChatAssistantMessage = {
        ...finalAssistantMessage,
        reasoning: 'now I can answer',
      }

      const html = renderToStaticMarkup(
        <AssistantToolMessageGroupItem
          {...baseProps}
          messages={[hiddenAssistantMessage, buildToolMessage('tool-1', [{ name: 'read' }, { name: 'read' }]), finalWithReasoning]}
        />,
      )

      expect(html).toContain('topos-agent-tool-run-summary')
      expect(mockedAssistantMessageReasoning).not.toHaveBeenCalled()
    })

    it('summarizes a settled trailing tool run even while no answer follows', () => {
      const html = renderToStaticMarkup(
        <AssistantToolMessageGroupItem
          {...baseProps}
          messages={[hiddenAssistantMessage, buildToolMessage('tool-1', [{ name: 'read' }, { name: 'read' }])]}
        />,
      )

      expect(html).toContain('topos-agent-tool-run-summary')
      expect(html).toContain('aria-expanded="false"')
    })

    it('keeps an active run expanded beneath its summary for pending approval', () => {
      const html = renderToStaticMarkup(
        <AssistantToolMessageGroupItem
          {...baseProps}
          messages={[
            hiddenAssistantMessage,
            buildToolMessage('tool-1', [
              { name: 'read' },
              {
                name: 'bash',
                status: ToolCallResponseStatus.PendingApproval,
              },
            ]),
            finalAssistantMessage,
          ]}
        />,
      )

      expect(html).toContain('topos-agent-tool-run-summary')
      expect(html).toContain('aria-expanded="true"')
    })

    it('keeps an ordinary running tool run collapsed by default', () => {
      const html = renderToStaticMarkup(
        <AssistantToolMessageGroupItem
          {...baseProps}
          messages={[
            hiddenAssistantMessage,
            buildToolMessage('tool-1', [
              {
                name: 'bash',
                status: ToolCallResponseStatus.Running,
              },
              {
                name: 'exec',
                status: ToolCallResponseStatus.Running,
              },
            ]),
          ]}
        />,
      )

      expect(html).toContain('topos-agent-tool-run-summary')
      expect(html).toContain('aria-expanded="false"')
    })

    // 这一组守的是折叠行的高度稳定性：一轮工具跑起来之后，模型每多调一次
    // 工具，都不能让折叠行之外多出一个节点——「现在在做什么」必须由折叠行
    // 自己说出来，而不是在它下面临时长出一行再收回去。
    it('folds an in-flight tool request into the run instead of ending it', () => {
      const requestingAssistantMessage: ChatAssistantMessage = {
        role: 'assistant',
        id: 'assistant-requesting',
        content: '',
        toolCallRequests: [{ id: 'call-next', name: 'grep' }],
        metadata: { generationState: 'streaming' },
      }

      const html = renderToStaticMarkup(
        <AssistantToolMessageGroupItem
          {...baseProps}
          messages={[hiddenAssistantMessage, buildToolMessage('tool-1', [{ name: 'read' }, { name: 'read' }]), requestingAssistantMessage]}
        />,
      )

      // 仍然只有一个段，且它知道自己还在跑。若请求消息切断了段，这一段会被
      // 当成已落定，跳动点就不会挂上。
      expect(summaryText(html)).toContain('Read 2 file(s)')
      expect(html).toContain('is-active')
    })

    it('counts an in-flight request toward the threshold that materializes the summary', () => {
      const requestingAssistantMessage: ChatAssistantMessage = {
        role: 'assistant',
        id: 'assistant-requesting',
        content: '',
        toolCallRequests: [{ id: 'call-next', name: 'grep' }],
        metadata: { generationState: 'streaming' },
      }

      const html = renderToStaticMarkup(
        <AssistantToolMessageGroupItem
          {...baseProps}
          messages={[hiddenAssistantMessage, buildToolMessage('tool-1', [{ name: 'read' }]), requestingAssistantMessage]}
        />,
      )

      // 一次已完成 + 一次在途 = 这一轮已经是复数，折叠行现在就该就位；等到
      // 第二条工具消息落地才成立的话，中间那一拍整块内容会先被顶下去一行。
      expect(html).toContain('topos-agent-tool-run-summary')
      expect(summaryText(html)).toContain('Read 1 file(s)')
      expect(html).toContain('is-active')
    })

    it('tallies a still-running call up front without restating it', () => {
      const html = renderToStaticMarkup(
        <AssistantToolMessageGroupItem
          {...baseProps}
          messages={[
            hiddenAssistantMessage,
            buildToolMessage('tool-1', [
              { name: 'read' },
              {
                name: 'read',
                status: ToolCallResponseStatus.Running,
              },
            ]),
          ]}
        />,
      )

      // 文字从调用进段的那一刻起就是终值，不会等它落定再被改写一次；在跑与否
      // 只体现为 is-active，不往行里添任何内容。
      expect(summaryText(html)).toContain('Read 2 file(s)')
      expect(html).toContain('is-active')
    })

    it('keeps the summary text identical while a turn opens with an empty shell', () => {
      const openingShellMessage: ChatAssistantMessage = {
        role: 'assistant',
        id: 'assistant-shell',
        content: '',
        metadata: { generationState: 'streaming' },
      }

      const html = renderToStaticMarkup(
        <AssistantToolMessageGroupItem
          {...baseProps}
          messages={[hiddenAssistantMessage, buildToolMessage('tool-1', [{ name: 'read' }, { name: 'read' }]), openingShellMessage]}
        />,
      )

      // 新一轮刚开、还没吐出任何请求：折叠行的文字与落定时逐字相同，只是挂上
      // 跳动点——而不是在它下面长出一个思考占位行再收回去。
      expect(summaryText(html)).toContain('Read 2 file(s)')
      expect(html).toContain('is-active')
    })

    it('stays active between a settled call and the next message while the run goes on', () => {
      const html = renderToStaticMarkup(
        <AssistantToolMessageGroupItem
          {...baseProps}
          turn={{ isEnd: true, messages: [], runState: 'streaming' }}
          messages={[hiddenAssistantMessage, buildToolMessage('tool-1', [{ name: 'read' }, { name: 'read' }])]}
        />,
      )

      // Every call has settled and no next message exists yet, yet the run is
      // still going: the model is preparing its next step. Judging by members
      // alone would read this as done and stop the dots.
      expect(html).toContain('is-active')
      expect(html).toContain('topos-agent-dot-loader-minimal')
    })

    it('gives each count its own node so a change can replay its animation', () => {
      const html = renderToStaticMarkup(
        <AssistantToolMessageGroupItem
          {...baseProps}
          messages={[
            hiddenAssistantMessage,
            buildToolMessage('tool-1', [{ name: 'read' }, { name: 'read' }, { name: 'grep' }]),
            finalAssistantMessage,
          ]}
        />,
      )

      // 数字必须是独立节点：它靠自己的 key 重挂来重播落位动画，插值成一整串
      // 文案就没有可以重挂的东西了。文案本身仍要完整、顺序不变。
      expect(html).toContain('topos-agent-tool-run-summary-count')
      expect(html).toMatch(/Read <span class="topos-agent-tool-run-summary-count">2<\/span> file\(s\)/)
      expect(summaryText(html)).toContain('Read 2 file(s)')
      expect(summaryText(html)).toContain('Searched 1 time(s)')
    })

    it('counts an edit once when the run also reports an edit summary', () => {
      const html = renderToStaticMarkup(
        <AssistantToolMessageGroupItem
          {...baseProps}
          messages={[
            hiddenAssistantMessage,
            buildToolMessage('tool-1', [
              { name: 'write', editedPath: 'a.md' },
              { name: 'edit', editedPath: 'b.md' },
            ]),
            finalAssistantMessage,
          ]}
        />,
      )

      // The edit summary names the files, so the `edit` bucket stays silent —
      // and the calls must not resurface as unclassified "other actions".
      expect(summaryText(html)).toContain('Edited 2 file(s)')
      expect(summaryText(html)).not.toContain('other action')
    })

    it('summarizes CLI capabilities instead of treating them as other actions', () => {
      const html = renderToStaticMarkup(
        <AssistantToolMessageGroupItem
          {...baseProps}
          messages={[
            hiddenAssistantMessage,
            buildToolMessage('tool-1', [
              { name: 'commandExecution', cliCapability: 'command_execution' },
              { name: 'fileChange', cliCapability: 'file_change' },
            ]),
          ]}
        />,
      )

      expect(summaryText(html)).toContain('Ran 1 command(s)')
      expect(summaryText(html)).toContain('Edited 1 file(s)')
      expect(summaryText(html)).not.toContain('other action')
    })
  })
})
