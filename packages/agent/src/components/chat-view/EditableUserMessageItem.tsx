import { type SerializedEditorState } from 'lexical'
import { type ReactNode, memo, useRef } from 'react'

import { type ChatSelectedSkill, type ChatUserMessage } from '../../types/chat.ts'
import { type Mentionable } from '../../types/mentionable.ts'

import ChatUserInput, { type ChatUserInputRef } from './chat-input/ChatUserInput.tsx'

export type EditableUserMessageItemProps = {
  message: ChatUserMessage
  chatUserInputRef: (ref: ChatUserInputRef | null) => void
  autoFocus?: boolean
  onInputChange: (content: SerializedEditorState) => void
  onSubmit: (content: SerializedEditorState) => void
  onFocus: () => void
  onMentionablesChange: (mentionables: Mentionable[]) => void
  onSelectedSkillsChange?: (skills: ChatSelectedSkill[]) => void
  displayMentionables?: Mentionable[]
  runtimeControls?: ReactNode
  onControlPopoverOpenChange?: (isOpen: boolean) => void
}

function EditableUserMessageItem({
  message,
  chatUserInputRef,
  autoFocus = false,
  onInputChange,
  onSubmit,
  onFocus,
  onMentionablesChange,
  onSelectedSkillsChange,
  displayMentionables,
  runtimeControls,
  onControlPopoverOpenChange,
}: EditableUserMessageItemProps) {
  const localInputRef = useRef<ChatUserInputRef | null>(null)

  const handleRegisterRef = (ref: ChatUserInputRef | null) => {
    localInputRef.current = ref
    chatUserInputRef(ref)
  }

  return (
    <ChatUserInput
      ref={handleRegisterRef}
      initialSerializedEditorState={message.content}
      autoFocus={autoFocus}
      onChange={onInputChange}
      onSubmit={onSubmit}
      onFocus={onFocus}
      mentionables={message.mentionables}
      setMentionables={onMentionablesChange}
      selectedSkills={message.selectedSkills ?? []}
      setSelectedSkills={onSelectedSkillsChange}
      displayMentionables={displayMentionables}
      runtimeControls={runtimeControls}
      showPlaceholder={false}
      controlLayout="inline"
      onControlPopoverOpenChange={onControlPopoverOpenChange}
    />
  )
}

export default memo(EditableUserMessageItem)
