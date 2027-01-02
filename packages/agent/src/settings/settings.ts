import type { CliChatMode } from '../core/cli-runtime/permission-profile.ts'
import type { CliRuntimeId } from '../core/cli-runtime/types.ts'
import type { ChatProject } from '../types/project.types.ts'

/** A chip under the empty chat's input box. */
export type ChatQuickAccessEntry = { type: 'skill'; name: string } | { type: 'snippet'; id: string }

export const DEFAULT_CHAT_QUICK_ACCESS_ENTRIES: ChatQuickAccessEntry[] = [
  { type: 'snippet', id: 'translate' },
  { type: 'snippet', id: 'review' },
]

export const getChatQuickAccessEntryKey = (entry: ChatQuickAccessEntry): string =>
  entry.type === 'skill' ? `skill:${entry.name}` : `snippet:${entry.id}`

type ByRuntime<T> = Partial<Record<CliRuntimeId, T>>

export interface ChatOptions {
  /** Height the person dragged the input box to, in pixels. */
  chatInputHeight?: number
  cliChatModeByRuntime?: ByRuntime<CliChatMode>
  cliAgentYoloEnabledByRuntime?: ByRuntime<boolean>
  /** The model a new conversation starts on; without one the CLI's own choice. */
  cliModelIdByRuntime?: ByRuntime<string>
  /** By `<runtime>:<model>`. */
  cliReasoningEffortByModel?: Record<string, string>
  enterKeyCreatesNewline?: boolean
  fullAccessWarningConfirmed?: boolean
  mentionDisplayMode?: 'inline' | 'badge'
  /** What the row of the sidebar shows: serialized `AgentRef`s. */
  pinnedAgents?: string[]
  /** The agent of the next new conversation: a serialized `AgentRef`. */
  lastAgent?: string
  quickAccessEntries?: ChatQuickAccessEntry[]
  showResponseInfo?: boolean
  /** Have a model name each conversation; on unless it says otherwise. */
  autoTitleEnabled?: boolean
  /** What that model is told; empty for the prompt that comes with Topos. */
  chatTitlePrompt?: string
  chatExportIncludeThinking?: boolean
  chatExportIncludeToolCalls?: boolean
  /** How large the chat is drawn, 1 being as it comes. */
  chatFontScale?: number
}

export interface NotificationOptions {
  enabled?: boolean
  channel?: 'sound' | 'system' | 'both'
  timing?: 'always' | 'when-unfocused'
  notifyOnApprovalRequired?: boolean
  notifyOnTaskCompleted?: boolean
}

/** What the chat remembers for the vault, in `.topos/config/agent.json`. */
export interface ChatSettings {
  /** Said to the agent at the start of every conversation. */
  systemPrompt?: string
  projects?: ChatProject[]
  notificationOptions?: NotificationOptions
  chatOptions: ChatOptions
}

export const DEFAULT_SETTINGS: ChatSettings = { chatOptions: {} }
