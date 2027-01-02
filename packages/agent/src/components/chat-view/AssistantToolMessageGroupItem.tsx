import { OWN_TOOLS, changesFiles, findOwnTool } from '../../core/cli-runtime/own-tools.ts'
import { ChevronRight } from '../../platform/icons.tsx'
import type { ReactNode } from 'react'
import { Fragment, memo, useCallback, useMemo, useState } from 'react'

import { useLanguage } from '../../contexts/language-context.tsx'
import { isCliToolCallCapability } from '../../core/cli-runtime/tool-call.ts'
import { type AssistantToolMessageGroup, type ChatAssistantMessage, type ChatToolMessage } from '../../types/chat.ts'
import type { MentionableAssistantQuote } from '../../types/mentionable.ts'
import type { ToolEditOperation } from '../../types/tool-call.types.ts'
import { ToolCallResponseStatus } from '../../types/tool-call.types.ts'
import { hasMatchingToolMessageForRequests, shouldRenderAssistantToolPreview } from '../../utils/chat/assistantToolPreview.ts'
import { type GroupEditSummary, collectGroupEditSummary } from '../../utils/chat/editSummary.ts'
import type { TimelineTurn } from '../../utils/chat/timelineTurns.ts'
import DotLoader from '../common/DotLoader.tsx'

import AssistantEditSummary, { renderDeltaPair } from './AssistantEditSummary.tsx'
import AssistantErrorCard from './AssistantErrorCard.tsx'
import AssistantMessageContent from './AssistantMessageContent.tsx'
import AssistantMessageReasoning from './AssistantMessageReasoning.tsx'
import AssistantToolMessageGroupActions from './AssistantToolMessageGroupActions.tsx'
import LLMResponseInlineInfo from './LLMResponseInlineInfo.tsx'
import { isReasoningActivityActive } from './reasoningActivity.ts'
import ToolMessage from './ToolMessage.tsx'

// user message 之后的首条 thinking 用多行预览面板；工具轮之间的保持单行。
const LEAD_REASONING_PREVIEW_LINES = 5

/**
 * Where the group stands: where its turn stands, which the surface computes
 * once for the whole timeline. A surface without turns (a subagent's
 * transcript) only has the group's own reply state to go by.
 */
const getMessageGroupRunState = ({
  messages,
  turn,
}: {
  messages: AssistantToolMessageGroup
  turn?: TimelineTurn
}): 'streaming' | 'waiting-approval' | 'completed' | 'aborted' | 'error' => {
  if (turn) {
    return turn.runState === 'settled' ? 'completed' : turn.runState
  }

  const assistantMessage = messages.find((message): message is ChatAssistantMessage => message.role === 'assistant')
  return assistantMessage?.metadata?.generationState ?? 'completed'
}

type AssistantMessageRenderPlan = {
  shouldShowAssistantToolPreview: boolean
  hasToolResponseForThis: boolean
  hidden: boolean
  visible: boolean
  rendersOnlyRunAffordances: boolean
}

// Single source of truth for "does this assistant message render anything",
// shared by the render loop and the tool-run collapsing segmentation below so
// the two can never drift apart.
const getAssistantMessageRenderPlan = ({
  message,
  nextMessage,
  groupMessages,
  hidePendingAssistantPlaceholders,
}: {
  message: ChatAssistantMessage
  nextMessage: AssistantToolMessageGroup[number] | undefined
  groupMessages: AssistantToolMessageGroup
  hidePendingAssistantPlaceholders: boolean
}): AssistantMessageRenderPlan => {
  const hasVisibleContent = message.content.trim().length > 0
  const hasVisibleReasoning = (message.reasoning ?? '').trim().length > 0
  const hasToolResponseForThis =
    nextMessage?.role === 'tool' ||
    hasMatchingToolMessageForRequests(message.toolCallRequests?.map((request) => request.id) ?? [], groupMessages)
  const shouldShowAssistantToolPreview = shouldRenderAssistantToolPreview({
    generationState: message.metadata?.generationState,
    toolCallRequestCount: message.toolCallRequests?.length ?? 0,
    hasToolMessages: hasToolResponseForThis,
  })
  const hidden =
    (hasToolResponseForThis || hidePendingAssistantPlaceholders) &&
    !hasVisibleContent &&
    !hasVisibleReasoning &&
    !shouldShowAssistantToolPreview

  const visible =
    !hidden &&
    Boolean(
      message.reasoning ||
      message.content ||
      (message.metadata?.generationState === 'error' && Boolean(message.metadata?.errorMessage)) ||
      (message.metadata?.generationState === 'streaming' && !message.content && !message.reasoning) ||
      shouldShowAssistantToolPreview,
    )

  // Renders nothing but the run's own affordances: a thinking block, the
  // in-flight tool-call preview, or the empty shell a turn opens with before
  // the provider has sent anything. None of that is narrative — it all
  // describes the tool run this message sits inside — so it folds into that
  // run's summary line instead of ending the run. Only narrative output
  // (an answer, an error card) ends it.
  const rendersOnlyRunAffordances =
    visible && !hasVisibleContent && !(message.metadata?.generationState === 'error' && Boolean(message.metadata?.errorMessage))

  return {
    shouldShowAssistantToolPreview,
    hasToolResponseForThis,
    hidden,
    visible,
    rendersOnlyRunAffordances,
  }
}

const TOOL_RUN_SUMMARY_BUCKET_ORDER = ['read', 'search', 'web', 'edit', 'command', 'other'] as const

type ToolRunSummaryBucket = (typeof TOOL_RUN_SUMMARY_BUCKET_ORDER)[number]

const CLI_TOOL_RUN_SUMMARY_BUCKET_BY_NAME: Record<string, ToolRunSummaryBucket> = {
  bash: 'command',
  exec: 'command',
  exec_command: 'command',
  shell: 'command',
  terminal: 'command',
  terminal_command: 'command',
  read: 'read',
  glob: 'search',
  grep: 'search',
  search: 'search',
  find: 'search',
  edit: 'edit',
  write: 'edit',
  apply_patch: 'edit',
  websearch: 'web',
  web_search: 'web',
  fetch: 'web',
  scrape: 'web',
  web_scrape: 'web',
  ls: 'search',
}

type ToolCallRequestLike = ChatToolMessage['toolCalls'][number]['request']

/** How one call is counted in a collapsed run summary. */
const getToolRunSummaryBucket = (request: ToolCallRequestLike): ToolRunSummaryBucket => {
  if (isCliToolCallCapability(request, 'file_change')) return 'edit'
  if (isCliToolCallCapability(request, 'command_execution')) return 'command'
  const name = request.metadata?.cliToolCall?.name.toLowerCase() ?? ''
  const own = findOwnTool(OWN_TOOLS, name)
  if (own) return changesFiles(own.kind) ? 'edit' : own.kind
  return CLI_TOOL_RUN_SUMMARY_BUCKET_BY_NAME[name] ?? 'other'
}

const TOOL_RUN_SUMMARY_LABELS: Record<ToolRunSummaryBucket, { key: string; fallback: string }> = {
  read: { key: 'chat.toolRunSummary.read', fallback: 'Read {count} file(s)' },
  search: {
    key: 'chat.toolRunSummary.search',
    fallback: 'Searched {count} time(s)',
  },
  web: { key: 'chat.toolRunSummary.web', fallback: '{count} web lookup(s)' },
  edit: { key: 'chat.toolRunSummary.edit', fallback: 'Edited {count} file(s)' },
  command: {
    key: 'chat.toolRunSummary.command',
    fallback: 'Ran {count} command(s)',
  },
  other: {
    key: 'chat.toolRunSummary.other',
    fallback: '{count} other action(s)',
  },
}

type ToolRunSegment = {
  key: string
  startIndex: number
  endIndex: number
  /**
   * Index of the visible assistant message that settled this run. Its
   * thinking block belongs to the run narratively, so it collapses and
   * expands together with the run.
   */
  boundaryIndex: number | null
  bucketCounts: Partial<Record<ToolRunSummaryBucket, number>>
  /**
   * 本段里已成功完成的文件编辑聚合（复用 footer 用的同一套按路径去重 + 净差异
   * 逻辑）。为 null 表示本段没有任何编辑调用已经成功返回——可能是纯只读段，
   * 也可能是编辑还在跑/失败了，这两种情况都退回普通的分桶计数文案。
   */
  editSummary: GroupEditSummary | null
  requiresUserAction: boolean
  /**
   * 本段此刻还有事情没做完：有请求还没建出工具消息、有调用还没落定、成员
   * 助手消息仍在流式生成，或者运行还没结束而本段是这组里的最后一样东西——
   * 后一条覆盖工具刚落定、下一条消息还没出现的空档，此时成员全已落定，只看
   * 成员会把仍在工作的段误判成已结束。为真时摘要文字后面挂一组跳动点，与
   * 「思考中」同一个加载器。
   */
  isActive: boolean
}

const isSettledToolCallStatus = (status: ToolCallResponseStatus): boolean =>
  status !== ToolCallResponseStatus.Running &&
  status !== ToolCallResponseStatus.PendingApproval &&
  status !== ToolCallResponseStatus.AwaitingUserInput

const getFileBaseName = (path: string): string => {
  const segments = path.split('/')
  return segments[segments.length - 1] || path
}

const EDIT_FILE_SUMMARY_LABELS: Record<ToolEditOperation, { key: string; fallback: string }> = {
  edit: { key: 'chat.toolRunSummary.editedFile', fallback: 'Edited {name}' },
  create: {
    key: 'chat.toolRunSummary.createdFile',
    fallback: 'Created {name}',
  },
  delete: {
    key: 'chat.toolRunSummary.deletedFile',
    fallback: 'Deleted {name}',
  },
}

/**
 * 摘要行的文案分两部分：`clauses`（纯文本短语，逗号/·拼接）和 `stats`
 * （行尾带色的 +N/-M，渲染成 JSX 而不是字符串)。是否点名文件、要不要带数字，
 * 完全由 `editSummary` 是否存在、`totalFiles`、`totalLineStatsAvailable` 决定：
 * - 没有已完成的编辑 → 跟以前完全一样的分桶计数，`·` 拼接。
 * - 恰好 1 个文件 → 点名该文件（按 create/edit/delete 换动词），逗号拼接。
 * - ≥2 个文件 → 不点名，只报数量，逗号拼接。
 * - 数字是否可信只看 `totalLineStatsAvailable`（footer 已验证过这个字段在
 *   「CLI 只按 turn 报总量」的场景下依然准确，不能逐文件判断）。
 */
const buildToolRunSummaryDisplay = (
  segment: ToolRunSegment,
  t: (keyPath: string, fallback?: string) => string,
): {
  clauses: { key: string; node: ReactNode }[]
  separator: string
  stats: [number, number] | null
} => {
  const { editSummary } = segment
  const clauses: { key: string; node: ReactNode }[] = []

  // 按 {count} 拆模板而不是直接插值：数字必须单独成节点，才能在它变化时靠换
  // key 重挂来重播入场动画。拆而不是插值的理由和下面 {tool} 那处一样——数字
  // 在句子里的位置由各语言的模板决定，这里不能假设它在末尾。
  const renderCountLabel = (template: string, count: number, replacements: Record<string, string> = {}): ReactNode => {
    const fill = (text: string) =>
      Object.entries(replacements).reduce((filled, [token, value]) => filled.replace(`{${token}}`, value), text)
    const [before, after = ''] = template.split('{count}')
    return (
      <>
        {fill(before)}
        <span key={count} className="topos-agent-tool-run-summary-count">
          {count}
        </span>
        {fill(after)}
      </>
    )
  }

  if (editSummary && editSummary.totalFiles === 1) {
    const file = editSummary.files[0]
    const label = EDIT_FILE_SUMMARY_LABELS[file.operation]
    clauses.push({
      key: 'edit-file',
      node: t(label.key, label.fallback).replace('{name}', getFileBaseName(file.path)),
    })
  } else if (editSummary && editSummary.totalFiles >= 2) {
    const label = TOOL_RUN_SUMMARY_LABELS.edit
    clauses.push({
      key: 'edit',
      node: renderCountLabel(t(label.key, label.fallback), editSummary.totalFiles),
    })
  }

  const pushBucketClause = (bucket: ToolRunSummaryBucket) => {
    const count = segment.bucketCounts[bucket]
    if (!count) {
      return
    }
    const label = TOOL_RUN_SUMMARY_LABELS[bucket]
    clauses.push({
      key: bucket,
      node: renderCountLabel(t(label.key, label.fallback), count),
    })
  }

  // `other` is appended after the tool sets rather than in bucket order: it is
  // the residue of everything we could not name, so it belongs at the tail.
  TOOL_RUN_SUMMARY_BUCKET_ORDER.forEach((bucket) => {
    if (bucket === 'other' || (bucket === 'edit' && editSummary)) {
      return
    }
    pushBucketClause(bucket)
  })

  pushBucketClause('other')

  return {
    clauses,
    separator: editSummary ? ', ' : ' · ',
    // 折叠状态下成员一律不渲染，所以还没回来的那次调用只能由这行说出来。它是
    // 纯追加的行尾标记：出现和消失都不碰前面任何一个字，也不改变它们的位置。
    stats: editSummary && editSummary.totalLineStatsAvailable ? [editSummary.totalAddedLines, editSummary.totalRemovedLines] : null,
  }
}

export type AssistantToolMessageGroupItemProps = {
  messages: AssistantToolMessageGroup
  conversationId: string
  /**
   * The turn this group belongs to. Its footer — usage, edit summary,
   * actions — shows only on the turn's last slice once the turn has settled,
   * and counts the whole turn. Absent on surfaces without turns.
   */
  turn?: TimelineTurn
  suppressFooter?: boolean
  showInlineInfo?: boolean
  showRetryAction?: boolean
  showInsertAction?: boolean
  showCopyAction?: boolean
  showQuoteAction?: boolean
  onRetryGroup: (messageIds: string[]) => void
  onQuoteAssistantSelection: (payload: {
    id?: string
    annotationNumber?: number
    messageId: string
    conversationId: string
    content: string
    comment?: string
    selector?: MentionableAssistantQuote['selector']
  }) => void
  assistantQuotes?: readonly MentionableAssistantQuote[]
  onDeleteAssistantQuote?: (id: string) => void
  onOpenEditSummaryFile: (file: GroupEditSummary['files'][number]) => void
  /** What it changed can be taken back from its summary. */
  offersUndo?: boolean
  hidePendingAssistantPlaceholders?: boolean
  showRunningToolFooter?: boolean
}

function AssistantToolMessageGroupItem({
  messages,
  conversationId,
  turn,
  suppressFooter = false,
  showInlineInfo = true,
  showRetryAction = false,
  showInsertAction = true,
  showCopyAction = true,
  showQuoteAction = true,
  onRetryGroup,
  onQuoteAssistantSelection,
  assistantQuotes,
  onDeleteAssistantQuote,
  onOpenEditSummaryFile,
  offersUndo = false,
  hidePendingAssistantPlaceholders = false,
  showRunningToolFooter = true,
}: AssistantToolMessageGroupItemProps) {
  const { t } = useLanguage()
  const displayedMessages = messages
  const turnDisplayedMessages = turn?.messages ?? messages
  const assistantMessages = displayedMessages.filter((message): message is ChatAssistantMessage => message.role === 'assistant')
  const groupRunState = getMessageGroupRunState({
    messages: displayedMessages,
    turn,
  })
  const isTurnEnd = turn?.isEnd ?? true
  const isRunActive = groupRunState === 'streaming' || groupRunState === 'waiting-approval'

  const messageRenderPlans = useMemo(
    () =>
      displayedMessages.map((message, index) =>
        message.role === 'assistant'
          ? getAssistantMessageRenderPlan({
              message,
              nextMessage: displayedMessages[index + 1],
              groupMessages: displayedMessages,
              hidePendingAssistantPlaceholders,
            })
          : null,
      ),
    [displayedMessages, hidePendingAssistantPlaceholders],
  )

  // A run of two or more tool calls — plus the assistant messages that only
  // narrate it (thinking blocks, the in-flight tool preview, the empty shell a
  // turn opens with) — gets a stable summary as soon as it is observed.
  // Details stay collapsed by default; only a run requiring user action
  // expands automatically so approval and answer controls remain immediately
  // available.
  const toolRunSegments = useMemo(() => {
    const segments: ToolRunSegment[] = []
    let firstMemberIndex = -1
    let lastMemberIndex = -1
    let toolMessages: ChatToolMessage[] = []
    let pendingRequestCount = 0
    let hasStreamingMember = false

    const addMember = (index: number) => {
      if (firstMemberIndex === -1) {
        firstMemberIndex = index
      }
      lastMemberIndex = index
    }

    const close = (boundaryIndex: number | null) => {
      if (toolMessages.length > 0) {
        const toolCalls = toolMessages.flatMap((message) => message.toolCalls)
        // A request the model has emitted but whose tool message does not exist
        // yet counts toward the threshold. Without it the summary line would
        // only materialize one beat later, when that tool message lands, and
        // everything below it would shift by a row in the meantime.
        if (toolCalls.length + pendingRequestCount >= 2) {
          const bucketCounts: ToolRunSegment['bucketCounts'] = {}
          for (const call of toolCalls) {
            const bucket = getToolRunSummaryBucket(call.request)
            bucketCounts[bucket] = (bucketCounts[bucket] ?? 0) + 1
          }
          segments.push({
            key: toolMessages[0].id,
            startIndex: firstMemberIndex,
            endIndex: lastMemberIndex,
            boundaryIndex,
            bucketCounts,
            editSummary: collectGroupEditSummary(toolMessages),
            requiresUserAction: toolCalls.some(
              (call) =>
                call.response.status === ToolCallResponseStatus.PendingApproval ||
                call.response.status === ToolCallResponseStatus.AwaitingUserInput,
            ),
            isActive:
              pendingRequestCount > 0 ||
              hasStreamingMember ||
              toolCalls.some((call) => !isSettledToolCallStatus(call.response.status)) ||
              (boundaryIndex === null && groupRunState === 'streaming'),
          })
        }
      }
      firstMemberIndex = -1
      lastMemberIndex = -1
      toolMessages = []
      pendingRequestCount = 0
      hasStreamingMember = false
    }

    displayedMessages.forEach((message, index) => {
      if (message.role === 'tool') {
        addMember(index)
        toolMessages.push(message)
        return
      }
      const plan = message.role === 'assistant' ? messageRenderPlans[index] : null
      if (message.role === 'assistant' && plan?.rendersOnlyRunAffordances) {
        addMember(index)
        if (plan.shouldShowAssistantToolPreview) {
          // Only an unanswered request belongs here. A thinking-only message
          // whose requests already have a tool message would double-count.
          pendingRequestCount += message.toolCallRequests?.length ?? 0
        }
        if (message.metadata?.generationState === 'streaming') {
          hasStreamingMember = true
        }
        return
      }
      const rendersNothing = message.role === 'assistant' && !plan?.visible
      if (rendersNothing) {
        return
      }
      close(index)
    })
    close(null)

    return segments
  }, [displayedMessages, messageRenderPlans, groupRunState])

  const toolRunSegmentByIndex = useMemo(() => {
    const byIndex = new Map<number, ToolRunSegment>()
    for (const segment of toolRunSegments) {
      for (let index = segment.startIndex; index <= segment.endIndex; index++) {
        byIndex.set(index, segment)
      }
    }
    return byIndex
  }, [toolRunSegments])

  const toolRunBoundaryByIndex = useMemo(() => {
    const byIndex = new Map<number, ToolRunSegment>()
    for (const segment of toolRunSegments) {
      if (segment.boundaryIndex !== null) {
        byIndex.set(segment.boundaryIndex, segment)
      }
    }
    return byIndex
  }, [toolRunSegments])

  const [expandedToolRunKeys, setExpandedToolRunKeys] = useState<ReadonlySet<string>>(() => new Set())
  const toggleToolRunSegment = useCallback((key: string) => {
    setExpandedToolRunKeys((prev) => {
      const next = new Set(prev)
      if (next.has(key)) {
        next.delete(key)
      } else {
        next.add(key)
      }
      return next
    })
  }, [])

  const hasPendingAssistantShell = assistantMessages.some(
    (message) =>
      message.metadata?.generationState === 'streaming' && !message.content && !message.reasoning && !message.toolCallRequests?.length,
  )
  const groupEditSummary = useMemo(() => collectGroupEditSummary(turnDisplayedMessages), [turnDisplayedMessages])

  return (
    <div className="topos-agent-assistant-tool-message-group">
      <div className="topos-agent-assistant-group-body">
        {displayedMessages.map((message, messageIndex) => {
          const renderPlan = message.role === 'assistant' ? messageRenderPlans[messageIndex] : null
          const isReasoningActive = isReasoningActivityActive({
            messages: displayedMessages,
            messageIndex,
            isRunActive,
          })
          const reasoningGenerationState =
            message.role === 'assistant' && message.reasoning
              ? isReasoningActive
                ? 'streaming'
                : message.metadata?.generationState === 'aborted' || message.metadata?.generationState === 'error'
                  ? message.metadata.generationState
                  : 'completed'
              : message.role === 'assistant'
                ? message.metadata?.generationState
                : undefined
          const shouldShowAssistantToolPreview = renderPlan?.shouldShowAssistantToolPreview ?? false

          if (renderPlan?.hidden) {
            return null
          }

          // The thinking block right before the answer belongs to the
          // preceding tool run — fold and unfold it with that run.
          const boundaryToolRunSegment = toolRunBoundaryByIndex.get(messageIndex)
          const isReasoningFoldedIntoRun = boundaryToolRunSegment !== undefined && !expandedToolRunKeys.has(boundaryToolRunSegment.key)

          const renderedMessage =
            message.role === 'assistant' ? (
              renderPlan?.visible ? (
                <div
                  key={message.id}
                  className={`topos-agent-chat-messages-assistant${
                    message.content.trim().length > 0 ? ' topos-agent-assistant-answer-item' : ''
                  }${!isReasoningFoldedIntoRun && (message.reasoning ?? '').trim().length > 0 ? ' topos-agent-has-visible-reasoning' : ''}`}
                >
                  {!isReasoningFoldedIntoRun &&
                    (message.reasoning ||
                      (message.metadata?.generationState === 'streaming' && !message.content && !message.toolCallRequests?.length)) && (
                      <AssistantMessageReasoning
                        reasoning={message.reasoning ?? ''}
                        autoRetry={message.metadata?.autoRetry}
                        hasAnswerContent={message.content.trim().length > 0}
                        generationState={reasoningGenerationState}
                        reasoningDurationMs={message.metadata?.reasoningDurationMs}
                        previewLines={messageIndex === 0 ? LEAD_REASONING_PREVIEW_LINES : undefined}
                      />
                    )}
                  {(message.metadata?.generationState === 'streaming' ||
                    message.content.trim().length > 0 ||
                    shouldShowAssistantToolPreview) && (
                    <AssistantMessageContent
                      messageId={message.id}
                      conversationId={conversationId}
                      content={message.content}
                      generationState={message.metadata?.generationState}
                      reasoningDurationMs={message.metadata?.reasoningDurationMs}
                      toolCallRequests={message.toolCallRequests}
                      showToolCallPreview={shouldShowAssistantToolPreview}
                      onQuote={onQuoteAssistantSelection}
                      assistantQuotes={assistantQuotes}
                      onDeleteQuote={onDeleteAssistantQuote}
                      enableSelectionQuote={showQuoteAction}
                    />
                  )}
                  {message.metadata?.generationState === 'error' && message.metadata.errorMessage && (
                    <AssistantErrorCard errorMessage={message.metadata.errorMessage} errorDetail={message.metadata.errorDetail} />
                  )}
                </div>
              ) : null
            ) : (
              <div key={message.id}>
                <ToolMessage message={message} conversationId={conversationId} showRunningFooter={showRunningToolFooter} />
              </div>
            )

          const toolRunSegment = toolRunSegmentByIndex.get(messageIndex)
          if (!toolRunSegment) {
            return renderedMessage
          }
          const isSegmentExpanded = expandedToolRunKeys.has(toolRunSegment.key) || toolRunSegment.requiresUserAction
          if (messageIndex !== toolRunSegment.startIndex) {
            return isSegmentExpanded ? renderedMessage : null
          }
          const summaryDisplay = buildToolRunSummaryDisplay(toolRunSegment, t)
          return (
            <Fragment key={`tool-run-${toolRunSegment.key}`}>
              <button
                type="button"
                className={`topos-agent-tool-run-summary${
                  isSegmentExpanded ? ' topos-agent-is-expanded' : ''
                }${toolRunSegment.isActive ? ' topos-agent-is-active' : ''}`}
                aria-expanded={isSegmentExpanded}
                onClick={() => toggleToolRunSegment(toolRunSegment.key)}
              >
                <span className="topos-agent-tool-run-summary-text">
                  {summaryDisplay.clauses.map((clause, clauseIndex) => (
                    <Fragment key={clause.key}>
                      {clauseIndex > 0 ? summaryDisplay.separator : null}
                      {clause.node}
                    </Fragment>
                  ))}
                </span>
                {toolRunSegment.isActive && <DotLoader variant="dots" className="topos-agent-assistant-message-metadata-loader" />}
                {summaryDisplay.stats && (
                  <span className="topos-agent-tool-run-summary-stats">{renderDeltaPair(...summaryDisplay.stats)}</span>
                )}
                <ChevronRight size={14} className="topos-agent-tool-run-summary-chevron" />
              </button>
              {isSegmentExpanded ? renderedMessage : null}
            </Fragment>
          )
        })}
      </div>
      {groupEditSummary && isTurnEnd && !suppressFooter && !hasPendingAssistantShell && !isRunActive && (
        <AssistantEditSummary summary={groupEditSummary} offersUndo={offersUndo} onOpenFile={onOpenEditSummaryFile} />
      )}
      {displayedMessages.length > 0 && isTurnEnd && !hasPendingAssistantShell && !isRunActive && !suppressFooter && (
        <div className="topos-agent-assistant-message-footer">
          <AssistantToolMessageGroupActions
            messages={displayedMessages}
            showRetry={showRetryAction}
            showInsert={showInsertAction}
            showCopy={showCopyAction}
            onRetry={
              !isRunActive
                ? () => {
                    onRetryGroup(displayedMessages.map((message) => message.id))
                  }
                : undefined
            }
            isDisabled={isRunActive}
          />
          {showInlineInfo && <LLMResponseInlineInfo messages={turnDisplayedMessages} />}
        </div>
      )}
    </div>
  )
}

export default memo(AssistantToolMessageGroupItem)
