import { ChatIcon } from '../../platform/icons.tsx'
import { type ChatIconName, chatIconPath } from '../../platform/icon-paths.ts'

/**
 * An icon by a name that came from data, such as a project's; a puzzle piece
 * when the chat does not know it. Sized by the caller's CSS.
 */
export function ObsidianIcon({ name, className }: { name?: string; className?: string }) {
  const known = name && chatIconPath(name) ? (name as ChatIconName) : 'puzzle'
  return (
    <span className={`topos-agent-obsidian-icon${className ? ` ${className}` : ''}`} aria-hidden="true">
      <ChatIcon name={known} />
    </span>
  )
}
