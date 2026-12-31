import { Clock, Coins, Wrench, X } from '../../../platform/icons.tsx'
import { Suspense, lazy, useEffect, useId } from 'react'
import { createPortal } from 'react-dom'

import { useLanguage } from '../../../contexts/language-context.tsx'
import type { ChatMessage } from '../../../types/chat.ts'
import { groupAssistantAndToolMessages } from '../../../utils/chat/message-groups.ts'
import { formatTokenCount } from '../../../utils/llm/formatTokenCount.ts'

import { formatDuration } from './subagentCardUtils.ts'
import type { SubagentDetailStats, SubagentDisplayStatus } from './SubagentCardView.tsx'

const AssistantToolMessageGroupItem = lazy(async () => import('../AssistantToolMessageGroupItem.tsx'))

type SubagentDetailModalProps = {
  container: HTMLElement
  title: string
  modelName?: string
  prompt?: string
  taskId?: string
  status: SubagentDisplayStatus
  transcript?: readonly ChatMessage[]
  detailStats?: SubagentDetailStats
  isTranscriptLoading?: boolean
  onClose: () => void
}

function getStatusLabel(status: SubagentDisplayStatus, t: (key: string, fallback?: string) => string): string {
  switch (status) {
    case 'running':
      return t('chat.liveTask.statusRunning', 'Running')
    case 'success':
      return t('chat.liveTask.statusDone', 'Done')
    case 'aborted':
      return t('chat.liveTask.statusAborted', 'Aborted')
    case 'error':
      return t('chat.liveTask.statusError', 'Error')
    case 'dispatched':
      return t('chat.subagent.statusDispatched', 'Dispatched')
    default:
      return status
  }
}

export function SubagentDetailModal({
  container,
  title,
  modelName,
  prompt,
  taskId,
  status,
  transcript,
  detailStats,
  isTranscriptLoading = false,
  onClose,
}: SubagentDetailModalProps) {
  const { t } = useLanguage()
  const titleId = useId()

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [onClose])

  const groupedTranscript = transcript && transcript.length > 0 ? groupAssistantAndToolMessages(transcript) : null

  return createPortal(
    <div
      className="topos-agent-subagent-detail-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose()
        }
      }}
    >
      <div className="topos-agent-subagent-detail-panel">
        <div className="topos-agent-subagent-detail-header">
          <div className="topos-agent-subagent-detail-header-text">
            <div id={titleId} className="topos-agent-subagent-detail-title">
              {title}
            </div>
            <div className="topos-agent-subagent-detail-meta">
              {modelName && <span className="topos-agent-subagent-detail-meta-item">{modelName}</span>}
              <span className="topos-agent-subagent-detail-meta-item">{getStatusLabel(status, t)}</span>
              {detailStats?.durationMs && detailStats.durationMs > 0 && (
                <span className="topos-agent-subagent-detail-meta-item">
                  <Clock size={12} />
                  {formatDuration(detailStats.durationMs)}
                </span>
              )}
              {detailStats?.toolUseCount && detailStats.toolUseCount > 0 && (
                <span className="topos-agent-subagent-detail-meta-item">
                  <Wrench size={12} />
                  {t('chat.subagent.toolUseCount', '{count} tools').replace('{count}', String(detailStats.toolUseCount))}
                </span>
              )}
              {detailStats?.totalTokens && detailStats.totalTokens > 0 && (
                <span className="topos-agent-subagent-detail-meta-item">
                  <Coins size={12} />
                  {t('chat.subagent.tokenCount', '{count} tokens').replace('{count}', formatTokenCount(detailStats.totalTokens))}
                </span>
              )}
            </div>
          </div>
          <button
            type="button"
            className="topos-agent-icon-button topos-agent-subagent-detail-close"
            aria-label={t('common.close', 'Close')}
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </div>

        <div className="topos-agent-subagent-detail-body">
          {prompt && <div className="topos-agent-subagent-detail-prompt">{prompt}</div>}

          {isTranscriptLoading ? (
            <div className="topos-agent-subagent-detail-empty">{t('chat.subagent.loadingActivity', 'Loading activity…')}</div>
          ) : groupedTranscript ? (
            groupedTranscript.map((messageOrGroup) =>
              Array.isArray(messageOrGroup) ? (
                <Suspense
                  key={messageOrGroup.at(0)?.id ?? taskId ?? title}
                  fallback={
                    <div className="topos-agent-subagent-detail-empty">{t('chat.subagent.loadingActivity', 'Loading activity…')}</div>
                  }
                >
                  <AssistantToolMessageGroupItem
                    messages={messageOrGroup}
                    conversationId={taskId ?? 'subagent-transcript'}
                    suppressFooter
                    showInlineInfo={false}
                    showRetryAction={false}
                    showInsertAction={false}
                    showCopyAction={false}
                    showQuoteAction={false}
                    showRunningToolFooter={false}
                    onRetryGroup={() => {}}
                    onOpenEditSummaryFile={() => {}}
                    onQuoteAssistantSelection={() => {}}
                  />
                </Suspense>
              ) : null,
            )
          ) : (
            <div className="topos-agent-subagent-detail-empty">{t('chat.subagent.noActivity', 'No activity yet.')}</div>
          )}
        </div>
      </div>
    </div>,
    container,
  )
}
