import type { ReactNode } from 'react'

import type { AssistantToolMessageGroup } from '../../types/chat.ts'
import type { ChatTimelineItem } from '../../types/chat-timeline.ts'
import DotLoader from '../common/DotLoader.tsx'

import AssistantToolMessageGroupItem from './AssistantToolMessageGroupItem.tsx'
import type { ConversationTimelineRendererContract } from './conversation-surface-contract.ts'

export function renderConversationTimelineItem(item: ChatTimelineItem, contract: ConversationTimelineRendererContract): ReactNode {
  if (item.kind === 'compaction-pending') {
    return (
      <div className="topos-agent-chat-compaction-pending" data-anchor-message-id={item.anchorMessageId}>
        <div className="topos-agent-chat-compaction-pending-loader">
          <DotLoader text={contract.compaction.pendingTitle} />
        </div>
        <div className="topos-agent-chat-compaction-pending-description">{contract.compaction.pendingDescription}</div>
      </div>
    )
  }

  if (item.kind === 'compaction-divider') {
    const enteringClass = contract.compaction.isDividerEntering?.(item) ? ' topos-agent-is-entering' : ''
    return (
      <div className={`topos-agent-chat-compaction-divider${enteringClass}`}>
        <div className="topos-agent-chat-compaction-divider-title">{contract.compaction.dividerTitle}</div>
        <div className="topos-agent-chat-compaction-divider-line" />
        <div className="topos-agent-chat-compaction-divider-content">
          <div className="topos-agent-chat-compaction-divider-description">{contract.compaction.dividerDescription}</div>
        </div>
      </div>
    )
  }

  if (item.kind === 'session-fallback-divider') {
    // Structurally identical to the compaction divider above (see
    // `ChatTimelineSessionFallbackDividerItem`'s doc comment) — same
    // classes, but per-item text instead of the surface-wide
    // `contract.compaction` copy, since each notice names a different
    // unreachable profile.
    return (
      <div className="topos-agent-chat-compaction-divider">
        <div className="topos-agent-chat-compaction-divider-title">{item.title}</div>
        <div className="topos-agent-chat-compaction-divider-line" />
        <div className="topos-agent-chat-compaction-divider-content">
          <div className="topos-agent-chat-compaction-divider-description">{item.description}</div>
        </div>
      </div>
    )
  }

  if (item.kind === 'user-message') {
    const message = contract.messagesById.get(item.messageId)
    return message?.role === 'user' ? contract.renderUserMessage(message, item) : null
  }

  if (item.kind === 'assistant-group') {
    const messages = item.messageIds
      .map((messageId) => contract.messagesById.get(messageId))
      .filter((message): message is AssistantToolMessageGroup[number] => message !== undefined && message.role !== 'user')
    if (messages.length === 0) return null

    const assistantGroupProps = contract.getAssistantGroupProps(messages, item)
    if (!assistantGroupProps) {
      return contract.renderUnboundAssistantGroup?.(messages, item) ?? null
    }
    const actions = {
      ...contract.preset,
      ...contract.getAssistantActionOverrides?.(messages, item),
    }
    const content = (
      <AssistantToolMessageGroupItem
        messages={messages}
        {...assistantGroupProps}
        showInlineInfo={actions.showInlineInfo}
        showRetryAction={actions.showRetryAction}
        showInsertAction={actions.showInsertAction}
        showCopyAction={actions.showCopyAction}
        showQuoteAction={actions.showQuoteAction}
      />
    )
    return contract.wrapAssistantGroup?.(content, item) ?? content
  }

  if (item.kind === 'pending-response') {
    return contract.renderPendingResponse?.(item) ?? null
  }

  if (item.kind === 'bottom-anchor') {
    return <div className={contract.bottomAnchorClassName} aria-hidden="true" />
  }

  return null
}
