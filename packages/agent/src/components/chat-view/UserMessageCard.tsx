import { memo, useMemo } from 'react'
import type { KeyboardEvent } from 'react'

import { useSettings } from '../../contexts/settings-context.tsx'
import type { ChatSelectedSkill } from '../../types/chat.ts'
import type { UserMessageDisplaySnapshot } from '../../types/chat-timeline.ts'
import type { Mentionable } from '../../types/mentionable.ts'
import { getMentionableKey, serializeMentionable } from '../../utils/chat/mentionable.ts'

import ChatSkillBadge from './chat-input/ChatSkillBadge.tsx'
import MentionableBadge, { selectBadgeMentionables } from './chat-input/MentionableBadge.tsx'
import ReadOnlyUserMessageContent from './ReadOnlyUserMessageContent.tsx'

type UserMessageCardProps = {
  snapshot: UserMessageDisplaySnapshot
  onClick: () => void
  className?: string
  interactive?: boolean
}

const ReadOnlyBadge = memo(function ReadOnlyBadge({ mentionable }: { mentionable: Mentionable }) {
  return <MentionableBadge mentionable={mentionable} onDelete={() => {}} onClick={() => {}} showDeleteButton={false} />
})

const ReadOnlySkillBadge = memo(function ReadOnlySkillBadge({ skill }: { skill: ChatSelectedSkill }) {
  return <ChatSkillBadge skill={skill} onDelete={() => {}} showDeleteButton={false} />
})

function UserMessageCard({ snapshot, onClick, className, interactive = true }: UserMessageCardProps) {
  const { settings } = useSettings()
  const mentionDisplayMode = settings.chatOptions.mentionDisplayMode ?? 'inline'
  const badgeSkills = mentionDisplayMode === 'badge' ? snapshot.selectedSkills : []
  const badgeMentionables = selectBadgeMentionables(snapshot.mentionables, mentionDisplayMode)
  const fallbackText = useMemo(
    () =>
      snapshot.text
        .split('\n')
        .map((line) => line.trimEnd())
        .filter((line, _index, lines) => line.length > 0 || lines.length === 1)
        .join('\n'),
    [snapshot.text],
  )

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Enter' && event.key !== ' ') {
      return
    }
    event.preventDefault()
    onClick()
  }

  return (
    <div
      role={interactive ? 'button' : undefined}
      tabIndex={interactive ? 0 : undefined}
      className={`topos-agent-user-message-card topos-agent-chat-user-input-wrapper topos-agent-chat-user-input-wrapper--compact${className ? ` ${className}` : ''}`}
      onClick={interactive ? onClick : undefined}
      onKeyDown={interactive ? handleKeyDown : undefined}
    >
      {(badgeSkills.length > 0 || badgeMentionables.length > 0) && (
        <div className="topos-agent-chat-user-input-files topos-agent-user-message-card-badges">
          {badgeSkills.map((skill) => (
            <ReadOnlySkillBadge key={skill.name} skill={skill} />
          ))}
          {badgeMentionables.map((mentionable) => (
            <ReadOnlyBadge key={getMentionableKey(serializeMentionable(mentionable))} mentionable={mentionable} />
          ))}
        </div>
      )}

      <div className="topos-agent-chat-user-input-container">
        <div className="topos-agent-chat-user-input-editor">
          <div className="topos-agent-user-message-card-content">
            {fallbackText.length > 0 || snapshot.content ? (
              <ReadOnlyUserMessageContent content={snapshot.content} fallbackText={fallbackText} />
            ) : (
              <div className="topos-agent-chat-user-input-placeholder">Click to edit...</div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

export default memo(UserMessageCard)
