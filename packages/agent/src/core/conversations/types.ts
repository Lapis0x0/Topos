import type { CliChatMode } from '../cli-runtime/permission-profile.ts'
import type { CliRuntimeId, CliSessionRef } from '../cli-runtime/types.ts'

/** Which mode a conversation is in with each CLI it was on; one without a choice follows the default. */
export interface ConversationPreferences {
  readonly cliModeByRuntime: Readonly<Partial<Record<CliRuntimeId, CliChatMode>>>
  readonly cliYoloByRuntime: Readonly<Partial<Record<CliRuntimeId, boolean>>>
}

/**
 * What Topos keeps of a conversation: its name, its place in the list and the
 * session it is. What was said in it is the CLI's own to keep.
 */
export interface ConversationEntry extends Partial<ConversationPreferences> {
  id: string
  /** Empty until it has a name. */
  title: string
  createdAt: number
  updatedAt: number
  isPinned?: boolean
  pinnedAt?: number
  projectId?: string
  /**
   * Position in the list: larger is higher, among the pinned and the others
   * separately. Set when created and when dragged, never by activity.
   */
  sortKey: number
  cliSession: CliSessionRef
}

/** Where a conversation goes in the sidebar. Without `sortKey` it keeps its place. */
export interface ConversationPlacement {
  projectId: string | null
  isPinned: boolean
  sortKey?: number
}

export type ConversationPatch = { [K in keyof Omit<ConversationEntry, 'id' | 'createdAt'>]?: ConversationEntry[K] | null }

/** The entry with the patch laid over it; `null` takes a field away. */
export const patchEntry = (entry: ConversationEntry, patch: ConversationPatch): ConversationEntry =>
  Object.fromEntries(Object.entries({ ...entry, ...patch }).filter(([, value]) => value !== null)) as unknown as ConversationEntry
