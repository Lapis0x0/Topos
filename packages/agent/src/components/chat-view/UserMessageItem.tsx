import { type SerializedEditorState } from 'lexical'
import { Check, CopyIcon, Pencil, Trash2 } from '../../platform/icons.tsx'
import { memo, useEffect, useId, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'

import { useLanguage } from '../../contexts/language-context.tsx'
import { type ChatSelectedSkill, type ChatUserMessage } from '../../types/chat.ts'
import { type UserMessageDisplaySnapshot } from '../../types/chat-timeline.ts'
import { type Mentionable } from '../../types/mentionable.ts'

import type { ChatUserInputRef } from './chat-input/ChatUserInput.tsx'
import { editorStateToPlainText } from './chat-input/utils/editor-state-to-plain-text.ts'
import EditableUserMessageItem from './EditableUserMessageItem.tsx'
import UserMessageCard from './UserMessageCard.tsx'

export type UserMessageItemProps = {
  message: ChatUserMessage
  chatUserInputRef: (ref: ChatUserInputRef | null) => void
  onInputChange: (content: SerializedEditorState) => void
  onSubmit: (content: SerializedEditorState) => void
  onFocus: () => void
  onMentionablesChange: (mentionables: Mentionable[]) => void
  onSelectedSkillsChange?: (skills: ChatSelectedSkill[]) => void
  onDelete?: () => void
  displayMentionables?: Mentionable[]
  isFocused: boolean
  isActionDisabled?: boolean
  /** When false, the bubble stays read-only: no click-to-edit and no pencil. */
  canEdit?: boolean
  runtimeControls?: ReactNode
  onControlPopoverOpenChange?: (isOpen: boolean) => void
}

function UserActionButton({
  label,
  onClick,
  disabled,
  children,
}: {
  label: string
  onClick: () => void
  disabled?: boolean
  children: ReactNode
}) {
  const labelId = useId()
  return (
    <button
      type="button"
      className="topos-agent-icon-button topos-agent-user-message-action-btn"
      onClick={disabled ? undefined : onClick}
      aria-labelledby={labelId}
      disabled={disabled}
    >
      {children}
      <span id={labelId} className="topos-agent-sr-only">
        {label}
      </span>
    </button>
  )
}

function UserMessageActions({
  text,
  onEdit,
  onDelete,
  isDisabled,
  showEdit,
}: {
  text: string
  onEdit: () => void
  onDelete?: () => void
  isDisabled?: boolean
  showEdit: boolean
}) {
  const { t } = useLanguage()
  const [copied, setCopied] = useState(false)
  const copyResetTimerRef = useRef<number | null>(null)

  const copyLabel = t('common.copy', 'Copy')
  const editLabel = t('common.edit', 'Edit')
  const deleteLabel = t('common.delete', 'Delete')

  useEffect(() => {
    return () => {
      if (copyResetTimerRef.current !== null) {
        window.clearTimeout(copyResetTimerRef.current)
        copyResetTimerRef.current = null
      }
    }
  }, [])

  const handleCopy = () => {
    if (!text) return
    void navigator.clipboard
      .writeText(text)
      .then(() => {
        setCopied(true)
        if (copyResetTimerRef.current !== null) {
          window.clearTimeout(copyResetTimerRef.current)
        }
        copyResetTimerRef.current = window.setTimeout(() => {
          setCopied(false)
          copyResetTimerRef.current = null
        }, 1500)
      })
      .catch((error) => {
        console.error('Failed to copy user message', error)
      })
  }

  return (
    <div className="topos-agent-user-message-actions topos-agent-message-hover-actions">
      <UserActionButton label={copyLabel} onClick={copied ? () => undefined : handleCopy} disabled={text.length === 0}>
        {copied ? <Check size={12} /> : <CopyIcon size={12} />}
      </UserActionButton>
      {showEdit ? (
        <UserActionButton label={editLabel} onClick={onEdit} disabled={isDisabled}>
          <Pencil size={12} />
        </UserActionButton>
      ) : null}
      {onDelete ? (
        <UserActionButton label={deleteLabel} onClick={onDelete} disabled={isDisabled}>
          <Trash2 size={12} />
        </UserActionButton>
      ) : null}
    </div>
  )
}

function UserMessageItem({
  message,
  chatUserInputRef,
  onInputChange,
  onSubmit,
  onFocus,
  onMentionablesChange,
  onSelectedSkillsChange,
  onDelete,
  displayMentionables,
  isFocused,
  isActionDisabled,
  canEdit = true,
  runtimeControls,
  onControlPopoverOpenChange,
}: UserMessageItemProps) {
  const snapshot = useMemo<UserMessageDisplaySnapshot>(
    () => ({
      content: message.content,
      text: message.content ? editorStateToPlainText(message.content) : '',
      mentionables: displayMentionables ?? message.mentionables,
      selectedSkills: message.selectedSkills ?? [],
    }),
    [displayMentionables, message.content, message.mentionables, message.selectedSkills],
  )

  return (
    <div className="topos-agent-chat-messages-user" data-user-message-id={message.id}>
      {isFocused && canEdit ? (
        <EditableUserMessageItem
          message={message}
          chatUserInputRef={chatUserInputRef}
          autoFocus
          onInputChange={onInputChange}
          onSubmit={onSubmit}
          onFocus={onFocus}
          onMentionablesChange={onMentionablesChange}
          onSelectedSkillsChange={onSelectedSkillsChange}
          displayMentionables={displayMentionables}
          runtimeControls={runtimeControls}
          onControlPopoverOpenChange={onControlPopoverOpenChange}
        />
      ) : (
        <>
          <UserMessageCard snapshot={snapshot} onClick={onFocus} interactive={canEdit} />
          <UserMessageActions text={snapshot.text} onEdit={onFocus} onDelete={onDelete} isDisabled={isActionDisabled} showEdit={canEdit} />
        </>
      )}
    </div>
  )
}

export default memo(UserMessageItem)
