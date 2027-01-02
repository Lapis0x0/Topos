import type { ChatSettings } from '../../settings/settings.ts'
import type { CliChatMode } from '../cli-runtime/permission-profile.ts'
import type { CliRuntimeId } from '../cli-runtime/types.ts'
import type { ConversationEntry, ConversationPatch, ConversationPreferences } from './types.ts'

const NONE: ConversationPreferences = { cliModeByRuntime: {}, cliYoloByRuntime: {} }

const failed = (error: unknown) => console.error('Failed to save the mode of a conversation', error)

/** What the preferences are read from and written to. */
export interface PreferencesStorage {
  entry(conversationId: string): ConversationEntry | undefined
  patch(conversationId: string, patch: ConversationPatch): Promise<void>
  updateSettings(updater: (current: ChatSettings) => ChatSettings): Promise<void>
}

/**
 * The mode each conversation is in with each CLI. A choice is kept with the
 * conversation, once it is in the list, and becomes the default of the CLI's
 * next conversations.
 */
export class ConversationPreferencesStore {
  private readonly held = new Map<string, ConversationPreferences>()
  private readonly listeners = new Map<string, Set<() => void>>()

  constructor(private readonly storage: PreferencesStorage) {}

  /** A conversation's choices; stable until they change. */
  get(conversationId: string): ConversationPreferences {
    const held = this.held.get(conversationId)
    if (held) return held
    const entry = this.storage.entry(conversationId)
    if (!entry) return NONE
    const read = { cliModeByRuntime: entry.cliModeByRuntime ?? {}, cliYoloByRuntime: entry.cliYoloByRuntime ?? {} }
    this.held.set(conversationId, read)
    return read
  }

  subscribe(conversationId: string, listener: () => void): () => void {
    const listeners = this.listeners.get(conversationId) ?? new Set()
    this.listeners.set(conversationId, listeners.add(listener))
    return () => listeners.delete(listener)
  }

  /** Put a conversation in a mode; those to come start in the mode they would have. */
  keepCliMode(conversationId: string, runtimeId: CliRuntimeId, mode: CliChatMode, yoloEnabled: boolean): void {
    const current = this.get(conversationId)
    const next: ConversationPreferences = {
      cliModeByRuntime: { ...current.cliModeByRuntime, [runtimeId]: mode },
      cliYoloByRuntime: { ...current.cliYoloByRuntime, [runtimeId]: yoloEnabled },
    }
    this.held.set(conversationId, next)
    for (const listener of this.listeners.get(conversationId) ?? []) listener()
    if (this.storage.entry(conversationId)) this.storage.patch(conversationId, next).catch(failed)
  }

  setCliMode(conversationId: string, runtimeId: CliRuntimeId, mode: CliChatMode, yoloEnabled: boolean): void {
    this.keepCliMode(conversationId, runtimeId, mode, yoloEnabled)
    this.storage
      .updateSettings((settings) => ({
        ...settings,
        chatOptions: {
          ...settings.chatOptions,
          cliChatModeByRuntime: { ...settings.chatOptions.cliChatModeByRuntime, [runtimeId]: mode },
          cliAgentYoloEnabledByRuntime: { ...settings.chatOptions.cliAgentYoloEnabledByRuntime, [runtimeId]: yoloEnabled },
        },
      }))
      .catch(failed)
  }
}
