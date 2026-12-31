import { memo, useMemo } from 'react'

import { useLanguage } from '../../contexts/language-context.tsx'
import type { ChatAssistantMessage } from '../../types/chat.ts'
import type { MentionableAssistantQuote } from '../../types/mentionable.ts'
import { type ParsedTagContent, parseTagContents } from '../../utils/chat/parse-tag-content.ts'

import AssistantMessageReasoning from './AssistantMessageReasoning.tsx'
import AssistantSelectionQuoteButton from './AssistantSelectionQuoteButton.tsx'
import { getToolDisplayInfo, getToolLabels } from './ToolMessage.tsx'
import TransitioningMarkdown from './TransitioningMarkdown.tsx'

const hasRenderableAssistantContent = (blocks: ParsedTagContent[]): boolean =>
  blocks.some((block) => block.type === 'string' && block.content.trim().length > 0)

type AssistantMessageContentProps = {
  content: ChatAssistantMessage['content']
  generationState?: 'streaming' | 'completed' | 'aborted' | 'error'
  reasoningDurationMs?: number
  toolCallRequests?: ChatAssistantMessage['toolCallRequests']
  showToolCallPreview?: boolean
  messageId: string
  conversationId: string
  onQuote: (payload: {
    id?: string
    annotationNumber?: number
    messageId: string
    conversationId: string
    content: string
    comment?: string
    selector?: MentionableAssistantQuote['selector']
  }) => void
  assistantQuotes?: readonly MentionableAssistantQuote[]
  onDeleteQuote?: (id: string) => void
  enableSelectionQuote?: boolean
}

const NO_QUOTES: readonly MentionableAssistantQuote[] = []

export default memo(function AssistantMessageContent({
  content,
  generationState,
  reasoningDurationMs,
  toolCallRequests,
  showToolCallPreview = false,
  messageId,
  conversationId,
  onQuote,
  assistantQuotes = NO_QUOTES,
  onDeleteQuote,
  enableSelectionQuote = true,
}: AssistantMessageContentProps) {
  const { t } = useLanguage()

  const blocks = useMemo(() => parseTagContents(content), [content])
  const hasAnswerContent = useMemo(() => hasRenderableAssistantContent(blocks), [blocks])

  const toolPreviewText = useMemo(() => {
    if (!showToolCallPreview || !toolCallRequests?.length) {
      return null
    }
    const labels = getToolLabels(t)
    const toolNames = toolCallRequests
      .map((toolCall) => getToolDisplayInfo(toolCall, labels).displayName)
      .filter((name, index, arr) => name.length > 0 && arr.indexOf(name) === index)
    if (toolNames.length === 0) {
      return t('chat.toolCall.status.running', 'Running')
    }
    return `${t('chat.toolCall.status.running', 'Running')}: ${toolNames.join(', ')}`
  }, [showToolCallPreview, t, toolCallRequests])

  const renderedContent = (
    <>
      {blocks.map((block, blockIndex) =>
        block.type === 'string' ? (
          <div key={`string-${blockIndex}`}>
            <TransitioningMarkdown content={block.content} scale="base" generationState={generationState} />
          </div>
        ) : (
          <AssistantMessageReasoning
            key={`think-${blockIndex}`}
            reasoning={block.content}
            hasAnswerContent={hasAnswerContent}
            generationState={generationState}
            reasoningDurationMs={reasoningDurationMs}
          />
        ),
      )}
      {toolPreviewText && (
        <div className="topos-agent-toolcall-container topos-agent-assistant-tool-running-preview">
          <div className="topos-agent-toolcall">
            <div className="topos-agent-toolcall-header topos-agent-assistant-tool-running-preview-header">
              <div className="topos-agent-toolcall-header-content">
                <span className="topos-agent-toolcall-header-tool-name">{toolPreviewText}</span>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  )

  if (!enableSelectionQuote) {
    return renderedContent
  }

  return (
    <AssistantSelectionQuoteButton
      messageId={messageId}
      conversationId={conversationId}
      disabled={generationState === 'streaming'}
      quotes={assistantQuotes}
      onQuote={onQuote}
      onDeleteQuote={onDeleteQuote}
    >
      {renderedContent}
    </AssistantSelectionQuoteButton>
  )
})
