import { Sparkles, X } from '../../../platform/icons.tsx'

import { type ChatSelectedSkill } from '../../../types/chat.ts'

type ChatSkillBadgeProps = {
  skill: ChatSelectedSkill
  onDelete: () => void
  isFocused?: boolean
  showDeleteButton?: boolean
}

export default function ChatSkillBadge({ skill, onDelete, isFocused = false, showDeleteButton = true }: ChatSkillBadgeProps) {
  return (
    <div className={`topos-agent-chat-user-input-file-badge ${isFocused ? 'topos-agent-chat-user-input-file-badge-focused' : ''}`}>
      <div className="topos-agent-chat-user-input-file-badge-name">
        <Sparkles size={12} className="topos-agent-chat-user-input-file-badge-name-icon" />
        <span>{skill.name}</span>
      </div>
      {showDeleteButton && (
        <button
          type="button"
          className="topos-agent-chat-user-input-file-badge-delete"
          onClick={(event) => {
            event.stopPropagation()
            onDelete()
          }}
        >
          <X size={12} />
        </button>
      )}
    </div>
  )
}
