import type { ReactNode } from 'react'

import type { AssistantToolMessageGroup, ChatMessage, ChatUserMessage } from '../../types/chat.ts'
import type { ChatTimelineAssistantGroupItem, ChatTimelineItem } from '../../types/chat-timeline.ts'

import type { AssistantToolMessageGroupItemProps } from './AssistantToolMessageGroupItem.tsx'
import type { AssistantActionSurfacePreset } from './chat-surface-presets.ts'

export type ConversationAssistantGroupProps = Omit<
  AssistantToolMessageGroupItemProps,
  'messages' | 'showInlineInfo' | 'showRetryAction' | 'showInsertAction' | 'showCopyAction' | 'showQuoteAction'
>

export type ConversationTimelineRendererContract = {
  messagesById: ReadonlyMap<string, ChatMessage>
  preset: AssistantActionSurfacePreset
  compaction: {
    pendingTitle: string
    pendingDescription: string
    dividerTitle: string
    dividerDescription: string
    isDividerEntering?: (item: ChatTimelineItem) => boolean
  }
  renderUserMessage: (message: ChatUserMessage, item: Extract<ChatTimelineItem, { kind: 'user-message' }>) => ReactNode
  getAssistantGroupProps: (
    messages: AssistantToolMessageGroup,
    item: ChatTimelineAssistantGroupItem,
  ) => ConversationAssistantGroupProps | null
  getAssistantActionOverrides?: (
    messages: AssistantToolMessageGroup,
    item: ChatTimelineAssistantGroupItem,
  ) => Partial<AssistantActionSurfacePreset>
  wrapAssistantGroup?: (content: ReactNode, item: ChatTimelineAssistantGroupItem) => ReactNode
  renderUnboundAssistantGroup?: (messages: AssistantToolMessageGroup, item: ChatTimelineAssistantGroupItem) => ReactNode
  renderPendingResponse?: (item: Extract<ChatTimelineItem, { kind: 'pending-response' }>) => ReactNode
  bottomAnchorClassName: string
}
