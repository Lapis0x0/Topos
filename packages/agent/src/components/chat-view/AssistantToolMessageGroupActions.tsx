import { Check, CopyIcon, Import, RotateCcw } from '../../platform/icons.tsx'
import { notice } from '../../platform/app.ts'
import { htmlToMarkdown } from '../../platform/html-to-markdown.ts'
import type { ReactNode, Ref } from 'react'
import { useMemo, useRef, useState } from 'react'

import { useApp } from '../../contexts/app-context.tsx'
import { useLanguage } from '../../contexts/language-context.tsx'
import { type AssistantToolMessageGroup, type ChatAssistantMessage } from '../../types/chat.ts'
import { getToolMessageContent } from './ToolMessage.tsx'

function ActionIconButton({
  label,
  className = 'topos-agent-icon-button',
  disabled = false,
  tabIndex,
  buttonRef,
  onClick,
  children,
}: {
  label: string
  className?: string
  disabled?: boolean
  tabIndex?: number
  buttonRef?: Ref<HTMLButtonElement>
  onClick?: () => void
  children: ReactNode
}) {
  return (
    <button
      ref={buttonRef}
      type="button"
      onClick={disabled ? undefined : onClick}
      className={className}
      aria-label={label}
      disabled={disabled}
      tabIndex={tabIndex}
    >
      {children}
    </button>
  )
}

function CopyButton({ messages }: { messages: AssistantToolMessageGroup }) {
  const [copied, setCopied] = useState(false)
  const { t } = useLanguage()

  const content = useMemo(() => {
    return messages
      .map((message) => {
        switch (message.role) {
          case 'assistant':
            return message.content === '' ? null : message.content
          case 'tool':
            return getToolMessageContent(message, t)
          default:
            return null
        }
      })
      .filter(Boolean)
      .join('\n\n')
  }, [messages, t])

  const handleCopy = () => {
    void navigator.clipboard
      .writeText(content)
      .then(() => {
        setCopied(true)
        setTimeout(() => {
          setCopied(false)
        }, 1500)
      })
      .catch((error) => {
        console.error('Failed to copy assistant/tool messages', error)
      })
  }

  return (
    <ActionIconButton
      label={t('chat.copyMessage', 'Copy message')}
      onClick={
        copied
          ? undefined
          : () => {
              handleCopy()
            }
      }
    >
      {copied ? <Check size={12} /> : <CopyIcon size={12} />}
    </ActionIconButton>
  )
}

function InsertButton({ messages }: { messages: AssistantToolMessageGroup }) {
  const app = useApp()
  const { t } = useLanguage()
  const buttonRef = useRef<HTMLButtonElement | null>(null)
  const content = useMemo(() => {
    return messages
      .filter((message): message is ChatAssistantMessage => message.role === 'assistant')
      .map((message) => message.content.trim())
      .filter((value) => value.length > 0)
      .join('\n\n')
  }, [messages])

  const handleInsert = () => {
    const selectedText = (() => {
      const selection = (buttonRef.current?.ownerDocument.defaultView ?? window).getSelection()
      if (!selection || selection.rangeCount === 0) {
        return null
      }

      const rawText = selection.toString().trim()
      if (!rawText) {
        return null
      }

      const groupElement = buttonRef.current?.closest('.topos-agent-assistant-tool-message-group')
      if (!groupElement) {
        return null
      }

      const anchorNode = selection.anchorNode
      const focusNode = selection.focusNode
      if (!anchorNode || !focusNode) {
        return null
      }

      const isSelectionInCurrentGroup = groupElement.contains(anchorNode) && groupElement.contains(focusNode)

      if (!isSelectionInCurrentGroup) {
        return null
      }

      const range = selection.getRangeAt(0)
      const fragment = range.cloneContents()
      const container = document.createElement('div')
      container.append(fragment)

      const selectedMarkdown = htmlToMarkdown(container.innerHTML).trim()
      if (selectedMarkdown.length > 0) {
        return selectedMarkdown
      }

      return rawText
    })()

    const contentToInsert = selectedText ?? content

    if (!contentToInsert) {
      notice(t('chat.noAssistantContent', 'No assistant content to insert'))
      return
    }

    if (!app.insertMarkdown(contentToInsert)) {
      notice(t('chat.insertUnavailable', 'No active markdown editor found'))
      return
    }
    notice(t('chat.insertSuccess', 'Message inserted into the active note'))
  }

  return (
    <ActionIconButton label={t('chat.insertAtCursor', 'Insert / Replace at cursor')} buttonRef={buttonRef} onClick={handleInsert}>
      <Import size={12} />
    </ActionIconButton>
  )
}

export default function AssistantToolMessageGroupActions({
  messages,
  showRetry = true,
  showInsert = true,
  showCopy = true,
  onRetry,
  isDisabled = false,
}: {
  messages: AssistantToolMessageGroup
  showRetry?: boolean
  showInsert?: boolean
  showCopy?: boolean
  onRetry?: () => void
  isDisabled?: boolean
}) {
  const { t } = useLanguage()
  return (
    <div className="topos-agent-assistant-message-actions topos-agent-message-hover-actions">
      {showRetry && (
        <ActionIconButton label={t('chat.regenerate', 'Regenerate')} disabled={isDisabled || !onRetry} onClick={onRetry}>
          <RotateCcw size={12} />
        </ActionIconButton>
      )}
      {showInsert && <InsertButton messages={messages} />}
      {showCopy && <CopyButton messages={messages} />}
    </div>
  )
}
