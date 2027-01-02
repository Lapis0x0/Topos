import { isBuiltinTool } from '../../core/assistants/tools.ts'
import { clsx as cx } from 'clsx'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { type ReactNode, memo, useCallback, useEffect, useMemo, useState } from 'react'

import { useLanguage } from '../../contexts/language-context.tsx'
import { CLAUDE_EXIT_PLAN_MODE_TOOL } from '../../core/cli-runtime/claude/exitPlanMode.ts'
import { getCliToolCallDisplayName, getCliToolPresentationArguments, isCliToolCallCapability } from '../../core/cli-runtime/tool-call.ts'
import { OWN_TOOLS, findOwnTool } from '../../core/cli-runtime/own-tools.ts'
import { summarizeShellCommand } from '../../core/tools/shell-command-summary.ts'
import { notice } from '../../platform/app.ts'
import { ChevronDown, ChevronRight, Loader2 } from '../../platform/icons.tsx'
import { MOTION_DURATION_ENTER_S, MOTION_DURATION_EXIT_S, MOTION_EASE_OUT } from '../../styles/tokens/motion.ts'
import type { ChatToolMessage } from '../../types/chat.ts'
import {
  type ToolCallRequest,
  type ToolCallResponse,
  ToolCallResponseStatus,
  createCompleteToolCallArguments,
  getToolCallArgumentsObject,
  getToolCallArgumentsText,
} from '../../types/tool-call.types.ts'
import { SplitButton } from '../common/SplitButton.tsx'

import { AskUserQuestionPanel } from './AskUserQuestionPanel.tsx'
import { useChatRuntimeActions } from './chat-runtime-actions-context.tsx'
import { useCliSubagent } from './cli-subagent-context.tsx'
import { ObsidianCodeBlock } from './ObsidianMarkdown.tsx'
import { handleRuntimeToolAbort, handleRuntimeToolApproval, handleRuntimeToolRejection } from './runtime-action-handlers.ts'
import { CliSubagentCard } from './tool-cards/CliSubagentCard.tsx'
import { FileChangeList } from './tool-cards/EditDiffView.tsx'
import { LiveTaskCard } from './tool-cards/LiveTaskCard.tsx'
import { type ToolDisplayInfo, getToolHeadlineParts, getToolHeadlineText } from './toolHeadline.ts'

export type TranslateFn = (keyPath: string, fallback?: string) => string

export type ToolLabels = {
  statusLabels: Record<ToolCallResponseStatus, string>
  unknownStatus: string
  terminalCommand: string
  /** The title of one of the app's own tools. */
  ownTool: (name: string) => string
  parameters: string
  command: string
  approvalReason: string
  fullRequest: string
  noParameters: string
  result: string
  error: string
  rejectionReason: string
  allow: string
  reject: string
  abort: string
  allowForThisChat: string
  moreOptions: string
  approvePlan: string
  stayInPlan: string
}

type ToolRequestLike = Pick<ToolCallRequest, 'name' | 'arguments' | 'metadata'>

export const getToolLabels = (t: TranslateFn): ToolLabels => ({
  statusLabels: {
    [ToolCallResponseStatus.PendingApproval]: t('chat.toolCall.status.call', 'Call'),
    [ToolCallResponseStatus.Rejected]: t('chat.toolCall.status.rejected', 'Rejected'),
    [ToolCallResponseStatus.Running]: t('chat.toolCall.status.running', 'Running'),
    [ToolCallResponseStatus.Success]: '',
    [ToolCallResponseStatus.Error]: t('chat.toolCall.status.failed', 'Failed'),
    [ToolCallResponseStatus.Aborted]: t('chat.toolCall.status.aborted', 'Aborted'),
    [ToolCallResponseStatus.AwaitingUserInput]: t('chat.toolCall.status.awaitingUserInput', 'Awaiting'),
  },
  unknownStatus: t('chat.toolCall.status.unknown', 'Unknown'),
  ownTool: (name) => t(`tool.${name}`, name),
  terminalCommand: t('chat.toolCall.displayName.terminal_command', 'Terminal command'),
  parameters: t('chat.toolCall.parameters', 'Parameters'),
  command: t('chat.toolCall.command', 'Command'),
  approvalReason: t('chat.toolCall.approvalReason', 'Reason'),
  fullRequest: t('chat.toolCall.fullRequest', 'Full request'),
  noParameters: t('chat.toolCall.noParameters', 'No parameters'),
  result: t('chat.toolCall.result', 'Result'),
  error: t('chat.toolCall.error', 'Error'),
  rejectionReason: t('chat.toolCall.rejectionReason', 'Rejection reason'),
  allow: t('chat.toolCall.allow', 'Allow'),
  reject: t('chat.toolCall.reject', 'Reject'),
  abort: t('chat.toolCall.abort', 'Abort'),
  allowForThisChat: t('chat.toolCall.allowForThisChat', 'Allow for this chat'),
  moreOptions: t('chat.toolCall.moreOptions', 'More options'),
  approvePlan: t('chat.toolCall.approvePlan', 'Approve plan'),
  stayInPlan: t('chat.toolCall.stayInPlan', 'Stay in plan'),
})

/** Failed and rejected calls show the error or the reason instead of the change. */
const DRAWN_STATUSES: ReadonlySet<ToolCallResponseStatus> = new Set([
  ToolCallResponseStatus.Success,
  ToolCallResponseStatus.PendingApproval,
  ToolCallResponseStatus.Running,
])

/**
 * The expanded body of a CLI `file_change` call: the rows its runtime's
 * mapping layer built. `null` (not a file change, or nothing pre-built) leaves
 * the default sections. Read-only in every status, approval included — the
 * agent executes the write and hears only approve or reject, so per-hunk
 * choices here would reach no one.
 */
const renderCliFileChange = (request: ToolCallRequest, response: ToolCallResponse): ReactNode => {
  if (!isCliToolCallCapability(request, 'file_change') || !DRAWN_STATUSES.has(response.status)) {
    return null
  }
  const files = request.metadata?.fileChangeRows
  return files?.length ? <FileChangeList files={files} /> : null
}

const TOOL_RESULT_DISPLAY_MAX_CHARS = 12000

/**
 * 工具进入 Running 后，等待这么久仍未结束才展示中止按钮。
 * 更短的调用由用户输入框的整体停止按钮兜底，不必为其闪现一次卡片内按钮。
 */
const RUNNING_ABORT_ACTION_DELAY_MS = 5000

export const getToolResultDisplayText = (response: ToolCallResponse): string => {
  if (response.status !== ToolCallResponseStatus.Success) {
    return ''
  }

  const text = response.data.text
  if (text.length <= TOOL_RESULT_DISPLAY_MAX_CHARS) {
    return text
  }

  const hiddenChars = text.length - TOOL_RESULT_DISPLAY_MAX_CHARS
  return `${text.slice(
    0,
    TOOL_RESULT_DISPLAY_MAX_CHARS,
  )}\n\n[Display shortened by ${hiddenChars} characters. The assistant received the full tool result.]`
}

const getToolCallParametersText = (rawArguments: ToolCallRequest['arguments'] | undefined, noParametersLabel: string): string => {
  const parsed = getToolCallArgumentsObject(rawArguments)
  return parsed ? JSON.stringify(parsed, null, 2) : (getToolCallArgumentsText(rawArguments) ?? noParametersLabel)
}

export const getToolDisplayInfo = (request: ToolRequestLike, labels: ToolLabels): ToolDisplayInfo => {
  if (!isCliToolCallCapability(request, 'command_execution')) {
    const cliToolCall = request.metadata?.cliToolCall
    const own = cliToolCall && findOwnTool(OWN_TOOLS, cliToolCall.name)
    if (own) {
      const { path, query } = getToolCallArgumentsObject(request.arguments) ?? {}
      const about = path ?? query
      return { displayName: labels.ownTool(own.name), ...(typeof about === 'string' ? { summaryText: about } : {}) }
    }
    if (cliToolCall?.runtimeId === 'topos' && !cliToolCall.namespace && isBuiltinTool(cliToolCall.name)) {
      const { path, query, url, pattern } = getToolCallArgumentsObject(request.arguments) ?? {}
      const about = query ?? url ?? pattern ?? path
      return { displayName: labels.ownTool(cliToolCall.name), ...(typeof about === 'string' ? { summaryText: about } : {}) }
    }
    return {
      displayName: cliToolCall ? getCliToolCallDisplayName(cliToolCall) : request.name,
    }
  }
  const command = getToolCallArgumentsObject(request.arguments)?.command
  const summaryText = typeof command === 'string' ? summarizeShellCommand(command, { streaming: false }) : undefined
  return {
    displayName: labels.terminalCommand,
    ...(summaryText ? { summaryText } : {}),
  }
}

export const getToolMessageContent = (message: ChatToolMessage, t: TranslateFn): string => {
  const labels = getToolLabels(t)
  return message.toolCalls
    .map((toolCall) =>
      [
        getToolHeadlineText({
          status: toolCall.response.status,
          displayInfo: getToolDisplayInfo(toolCall.request, labels),
          labels,
          editSummary:
            toolCall.response.status === ToolCallResponseStatus.Success ? toolCall.response.data.metadata?.editSummary : undefined,
        }),
        ...(toolCall.request.arguments ? [`${labels.parameters}: ${getToolCallArgumentsText(toolCall.request.arguments) ?? ''}`] : []),
      ].join('\n'),
    )
    .join('\n')
}

const ToolMessage = memo(function ToolMessage({
  message,
  conversationId,
  showRunningFooter = true,
}: {
  message: ChatToolMessage
  conversationId: string
  showRunningFooter?: boolean
}) {
  return (
    <div className="topos-agent-toolcall-container">
      <AnimatePresence initial={false}>
        {message.toolCalls.map((toolCall, index) => (
          <motion.div
            key={toolCall.request.id}
            className={cx(index > 0 && 'topos-agent-toolcall-border-top')}
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{
              duration: MOTION_DURATION_ENTER_S,
              ease: MOTION_EASE_OUT,
            }}
          >
            <MemoizedToolCallItem
              request={toolCall.request}
              response={toolCall.response}
              conversationId={conversationId}
              showRunningFooter={showRunningFooter}
            />
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  )
})

type ToolCallItemProps = {
  request: ToolCallRequest
  response: ToolCallResponse
  conversationId: string
  showRunningFooter?: boolean
}

function ToolCallItem(props: ToolCallItemProps) {
  const { request, response, conversationId } = props
  if (!isCliToolCallCapability(request, 'user_question')) {
    return <ToolCallCard {...props} />
  }
  if (request.arguments?.kind === 'partial') {
    return <PendingQuestion />
  }
  const presentationArguments = getCliToolPresentationArguments(request)
  return (
    <AskUserQuestionPanel
      request={
        presentationArguments
          ? {
              ...request,
              arguments: createCompleteToolCallArguments({
                value: presentationArguments,
              }),
            }
          : request
      }
      response={response}
      conversationId={conversationId}
    />
  )
}

/**
 * What Codex asks to be allowed: the command and why. The request around them
 * is for the program (ids, times, policies), so it waits until it is opened.
 */
function CodexApprovalRequest({ request, labels }: { request: ToolCallRequest; labels: ToolLabels }) {
  const [isOpen, setIsOpen] = useState(false)
  const { command, reason } = getToolCallArgumentsObject(request.arguments) ?? {}
  return (
    <>
      {typeof command === 'string' && command && (
        <div className="topos-agent-toolcall-content-section">
          <div>{labels.command}:</div>
          <ObsidianCodeBlock language="sh" content={command} />
        </div>
      )}
      {typeof reason === 'string' && reason && (
        <div className="topos-agent-toolcall-content-section">
          <div>{labels.approvalReason}:</div>
          <div className="topos-agent-toolcall-approval-reason">{reason}</div>
        </div>
      )}
      <div className="topos-agent-toolcall-content-section">
        <button type="button" className="topos-agent-toolcall-full-request" aria-expanded={isOpen} onClick={() => setIsOpen(!isOpen)}>
          {labels.fullRequest}
          {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        </button>
        {isOpen && <ObsidianCodeBlock language="json" content={getToolCallParametersText(request.arguments, labels.noParameters)} />}
      </div>
    </>
  )
}

function PendingQuestion() {
  const { t } = useLanguage()
  return (
    <div className="topos-agent-ask-user-question topos-agent-ask-user-question--pending">
      <div className="topos-agent-ask-user-question-header">
        <Loader2 size={14} className="topos-agent-spinner" />
        <span>{t('chat.askUserQuestion.generating', 'Writing a question…')}</span>
      </div>
    </div>
  )
}

function ToolCallCard({ request, response, conversationId, showRunningFooter = true }: ToolCallItemProps) {
  const cliSubagent = useCliSubagent(request.id)
  const isNestedCliToolCall = Boolean(request.metadata?.cliToolCall?.parentCallId)
  const reduceMotion = useReducedMotion()
  const motionDuration = reduceMotion ? 0 : MOTION_DURATION_EXIT_S
  const { handleToolCall, handleAllowForConversation, handleReject, handleAbort } = useToolCall(request, conversationId)

  const [isOpen, setIsOpen] = useState(
    // Open by default if the tool call requires approval
    response.status === ToolCallResponseStatus.PendingApproval,
  )

  const { t } = useLanguage()
  const toolLabels = useMemo(() => getToolLabels(t), [t])
  const displayInfo = useMemo(() => getToolDisplayInfo(request, toolLabels), [request, toolLabels])
  const editSummary = response.status === ToolCallResponseStatus.Success ? response.data.metadata?.editSummary : undefined
  const headlineParts = useMemo(
    () =>
      getToolHeadlineParts({
        status: response.status,
        displayInfo,
        labels: toolLabels,
        editSummary,
      }),
    [displayInfo, editSummary, response.status, toolLabels],
  )
  const isCommand = isCliToolCallCapability(request, 'command_execution')
  // A plan hand-off is a decision, never a standing rule.
  const isExitPlanMode = request.name === CLAUDE_EXIT_PLAN_MODE_TOOL
  const pendingAllowLabel = isExitPlanMode ? toolLabels.approvePlan : toolLabels.allow
  const pendingRejectLabel = isExitPlanMode ? toolLabels.stayInPlan : toolLabels.reject
  const [showRunningActions, setShowRunningActions] = useState(false)
  useEffect(() => {
    if (!showRunningFooter || response.status !== ToolCallResponseStatus.Running) {
      setShowRunningActions(false)
      return
    }

    const timer = window.setTimeout(() => {
      setShowRunningActions(true)
    }, RUNNING_ABORT_ACTION_DELAY_MS)

    return () => {
      window.clearTimeout(timer)
    }
  }, [response.status, showRunningFooter])

  const footerMode: 'pending' | 'running' | null =
    response.status === ToolCallResponseStatus.PendingApproval
      ? 'pending'
      : showRunningFooter && response.status === ToolCallResponseStatus.Running && showRunningActions && !isCommand
        ? 'running'
        : null
  const isCodexApproval = response.status === ToolCallResponseStatus.PendingApproval && request.metadata?.cliToolCall?.runtimeId === 'codex'
  const shouldShowParameters = !isCommand || response.status === ToolCallResponseStatus.PendingApproval

  if (cliSubagent.presentation && cliSubagent.actions && cliSubagent.sessionRef) {
    return <CliSubagentCard presentation={cliSubagent.presentation} actions={cliSubagent.actions} sessionRef={cliSubagent.sessionRef} />
  }

  return (
    <div
      className={cx('topos-agent-toolcall', {
        'topos-agent-toolcall--nested': isNestedCliToolCall,
      })}
    >
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        className="topos-agent-toolcall-header"
        aria-expanded={isOpen}
        aria-controls={`topos-agent-toolcall-content-${request.id}`}
      >
        <div className="topos-agent-toolcall-header-content">
          <span className="topos-agent-toolcall-header-tool-name">
            <span className="topos-agent-toolcall-header-title">{headlineParts.titleText}</span>
            {headlineParts.summaryText && (
              <>
                <span className="topos-agent-toolcall-header-separator">: </span>
                <AnimatePresence mode="wait">
                  <motion.span
                    key={response.status}
                    className="topos-agent-toolcall-header-summary"
                    title={headlineParts.summaryText}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: motionDuration }}
                  >
                    {isCommand ? (
                      <span className="topos-agent-toolcall-header-summary-command">{headlineParts.summaryText}</span>
                    ) : (
                      headlineParts.summaryText
                    )}
                  </motion.span>
                </AnimatePresence>
              </>
            )}
            {typeof headlineParts.addedLines === 'number' &&
              typeof headlineParts.removedLines === 'number' &&
              (headlineParts.addedLines > 0 || headlineParts.removedLines > 0) && (
                <span className="topos-agent-toolcall-header-edit-deltas">
                  {headlineParts.addedLines > 0 && (
                    <span className="topos-agent-toolcall-header-edit-added">+{headlineParts.addedLines}</span>
                  )}
                  {headlineParts.removedLines > 0 && (
                    <span className="topos-agent-toolcall-header-edit-removed">-{headlineParts.removedLines}</span>
                  )}
                </span>
              )}
          </span>
        </div>
        <div className="topos-agent-toolcall-header-icon topos-agent-toolcall-header-icon--expand">
          {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        </div>
      </button>
      {isOpen &&
        (() => {
          const parameters = getToolCallParametersText(request.arguments, toolLabels.noParameters)
          const customContent = renderCliFileChange(request, response)

          return (
            <div id={`topos-agent-toolcall-content-${request.id}`} className="topos-agent-toolcall-content">
              {customContent ?? (
                <>
                  {isCodexApproval && <CodexApprovalRequest request={request} labels={toolLabels} />}
                  {shouldShowParameters && !isCodexApproval && (
                    <div className="topos-agent-toolcall-content-section">
                      <div>{toolLabels.parameters}:</div>
                      <ObsidianCodeBlock language="json" content={parameters} />
                    </div>
                  )}
                  {isCodexApproval ? null : isCommand ? (
                    <LiveTaskCard response={response} onAbort={handleAbort} />
                  ) : (
                    <>
                      {response.status === ToolCallResponseStatus.Success && (
                        <div className="topos-agent-toolcall-content-section">
                          <div>{toolLabels.result}:</div>
                          <ObsidianCodeBlock content={getToolResultDisplayText(response)} />
                        </div>
                      )}
                      {response.status === ToolCallResponseStatus.Error && (
                        <div className="topos-agent-toolcall-content-section">
                          <div>{toolLabels.error}:</div>
                          <ObsidianCodeBlock content={response.error} />
                        </div>
                      )}
                      {response.status === ToolCallResponseStatus.Rejected && response.reason && (
                        <div className="topos-agent-toolcall-content-section">
                          <div>{toolLabels.rejectionReason}:</div>
                          <ObsidianCodeBlock content={response.reason} />
                        </div>
                      )}
                    </>
                  )}
                </>
              )}
            </div>
          )
        })()}
      {footerMode && (
        <div key={footerMode} className="topos-agent-toolcall-footer">
          {footerMode === 'pending' && (
            <div className="topos-agent-toolcall-footer-actions">
              {isExitPlanMode ? (
                // 始终允许已禁用：直接渲染普通按钮，不展示下拉菜单
                <button
                  type="button"
                  onClick={() => {
                    void handleToolCall()
                    setIsOpen(false)
                  }}
                >
                  {pendingAllowLabel}
                </button>
              ) : (
                <SplitButton
                  primaryText={pendingAllowLabel}
                  moreLabel={toolLabels.moreOptions}
                  onPrimaryClick={() => {
                    void handleToolCall()
                    setIsOpen(false)
                  }}
                  menuOptions={[
                    {
                      label: toolLabels.allowForThisChat,
                      onClick: () => {
                        void handleAllowForConversation()
                        setIsOpen(false)
                      },
                    },
                  ]}
                />
              )}
              <button
                type="button"
                onClick={() => {
                  handleReject()
                  setIsOpen(false)
                }}
              >
                {pendingRejectLabel}
              </button>
            </div>
          )}
          {footerMode === 'running' && (
            <div className="topos-agent-toolcall-footer-actions">
              <button
                type="button"
                onClick={() => {
                  void handleAbort()
                }}
              >
                {toolLabels.abort}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

const MemoizedToolCallItem = memo(ToolCallItem)

function useToolCall(request: ToolCallRequest, conversationId: string) {
  const { t } = useLanguage()
  const { actions, conversation } = useChatRuntimeActions(conversationId)
  const onStale = useCallback(() => {
    notice(t('chat.toolCall.stale', 'This call belongs to a conversation that has ended or was reloaded. Please ask again.'))
  }, [t])

  const approve = useCallback(
    (allowForConversation: boolean) =>
      handleRuntimeToolApproval({
        actions,
        conversation,
        toolCallId: request.id,
        allowForConversation,
        onStale,
      }),
    [actions, conversation, onStale, request.id],
  )
  const handleToolCall = useCallback(() => approve(false), [approve])
  const handleAllowForConversation = useCallback(() => approve(true), [approve])

  const handleReject = useCallback(() => {
    void handleRuntimeToolRejection({
      actions,
      conversation,
      toolCallId: request.id,
      onStale,
    })
  }, [actions, conversation, onStale, request.id])

  const handleAbort = useCallback(
    () =>
      handleRuntimeToolAbort({
        actions,
        conversation,
        toolCallId: request.id,
        onStale,
      }),
    [actions, conversation, onStale, request.id],
  )

  return {
    handleToolCall,
    handleAllowForConversation,
    handleReject,
    handleAbort,
  }
}

export default ToolMessage
