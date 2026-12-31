import { clsx as cx } from 'clsx'
import { Bot, Check, X } from '../../../platform/icons.tsx'
import type { CSSProperties } from 'react'
import { useRef, useState } from 'react'

import { useLanguage } from '../../../contexts/language-context.tsx'
import type { ChatMessage } from '../../../types/chat.ts'

import { SubagentDetailModal } from './SubagentDetailModal.tsx'

export type SubagentDisplayStatus = 'running' | 'success' | 'error' | 'aborted' | 'dispatched'

export type SubagentDetailStats = {
  durationMs?: number
  toolUseCount?: number
  totalTokens?: number
}

type SubagentCardViewProps = {
  title: string
  subtitle: string
  status: SubagentDisplayStatus
  modelName?: string
  prompt?: string
  taskId?: string
  transcript?: readonly ChatMessage[]
  detailStats?: SubagentDetailStats
  isTranscriptLoading?: boolean
  onDetailOpenChange?: (isOpen: boolean) => void
}

const DOTM_SQUARE_4_OUTER_ORDER = [0, 1, 2, 3, 4, 15, -1, -1, -1, 5, 14, -1, -1, -1, 6, 13, -1, -1, -1, 7, 12, 11, 10, 9, 8] as const

const DOTM_SQUARE_4_MIDDLE_ORDER = [-1, -1, -1, -1, -1, -1, 0, 7, 6, -1, -1, 1, -1, 5, -1, -1, 2, 3, 4, -1, -1, -1, -1, -1, -1] as const

function DotmSquare4Loader() {
  return (
    <span className="topos-agent-dotm-square-4" aria-hidden="true">
      {DOTM_SQUARE_4_OUTER_ORDER.map((outerOrder, index) => {
        const middleOrder = DOTM_SQUARE_4_MIDDLE_ORDER[index]
        const order = outerOrder >= 0 ? outerOrder : middleOrder
        const className = cx(
          'topos-agent-dotm-square-4-dot',
          outerOrder >= 0 && 'topos-agent-dotm-square-4-dot--outer',
          middleOrder >= 0 && 'topos-agent-dotm-square-4-dot--middle',
          order < 0 && 'topos-agent-dotm-square-4-dot--inactive',
        )
        const style =
          order >= 0
            ? ({
                '--topos-agent-dotm-square-4-order': order,
              } as CSSProperties)
            : undefined
        return <span key={index} className={className} style={style} />
      })}
    </span>
  )
}

function SubagentStatusIcon({ status }: { status: SubagentDisplayStatus }) {
  switch (status) {
    case 'running':
      return <DotmSquare4Loader />
    case 'success':
      return <Check size={14} />
    case 'aborted':
    case 'error':
      return <X size={14} />
    default:
      return <Bot size={14} />
  }
}

export function SubagentCardView({
  title,
  subtitle,
  status,
  modelName,
  prompt,
  taskId,
  transcript,
  detailStats,
  isTranscriptLoading = false,
  onDetailOpenChange,
}: SubagentCardViewProps) {
  const { t } = useLanguage()
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [detailContainer, setDetailContainer] = useState<HTMLElement | null>(null)
  const cardRef = useRef<HTMLDivElement>(null)

  const setModalOpen = (isOpen: boolean) => {
    setIsModalOpen(isOpen)
    onDetailOpenChange?.(isOpen)
  }

  const openDetail = () => {
    const chatContainer = cardRef.current?.closest<HTMLElement>('.topos-agent-chat-container') ?? null
    if (!chatContainer) return
    setDetailContainer(chatContainer)
    setModalOpen(true)
  }

  return (
    <>
      <div
        ref={cardRef}
        className={cx(
          'topos-agent-subagent-card',
          status === 'running' && 'topos-agent-subagent-card--running',
          status === 'success' && 'topos-agent-subagent-card--success',
          status === 'error' && 'topos-agent-subagent-card--error',
          status === 'aborted' && 'topos-agent-subagent-card--aborted',
        )}
      >
        <div className="topos-agent-subagent-card-row">
          <button
            type="button"
            className="topos-agent-subagent-card-main"
            onClick={openDetail}
            aria-label={t('chat.subagent.openDetails', 'View subagent details')}
          >
            <span className="topos-agent-subagent-card-icon">
              <SubagentStatusIcon status={status} />
            </span>
            <span className="topos-agent-subagent-card-content">
              <span className="topos-agent-subagent-card-primary">
                <span className="topos-agent-subagent-card-title">{title}</span>
                {modelName && <span className="topos-agent-subagent-card-model">{modelName}</span>}
              </span>
              <span className="topos-agent-subagent-card-summary">{subtitle}</span>
            </span>
          </button>
        </div>
      </div>

      {isModalOpen && detailContainer && (
        <SubagentDetailModal
          container={detailContainer}
          title={title}
          modelName={modelName}
          prompt={prompt}
          taskId={taskId}
          status={status}
          transcript={transcript}
          detailStats={detailStats}
          isTranscriptLoading={isTranscriptLoading}
          onClose={() => setModalOpen(false)}
        />
      )}
    </>
  )
}
