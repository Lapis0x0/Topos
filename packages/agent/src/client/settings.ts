import type { Context } from '@topos/cordis'
import { DEFAULT_SETTINGS, type ChatOptions, type ChatSettings } from '../settings/settings.ts'

/** The vault configuration namespace of the chat, `.topos/config/agent.json`. */
export const AGENT_CONFIG = 'agent'

/** The settings in the namespace's values. */
export const settingsIn = (values: Readonly<Record<string, unknown>>): ChatSettings => ({ ...DEFAULT_SETTINGS, ...values })

export const readSettings = (ctx: Context): ChatSettings => ctx.config.get(AGENT_CONFIG, DEFAULT_SETTINGS)

export async function updateSettings(ctx: Context, updater: (current: ChatSettings) => ChatSettings): Promise<void> {
  // at hand from the start: the change is still made when this plugin is unloaded meanwhile
  const { config } = ctx
  await config.ready(AGENT_CONFIG)
  await config.update(AGENT_CONFIG, { ...updater(config.get(AGENT_CONFIG, DEFAULT_SETTINGS)) })
}

export const updateChatOptions = (ctx: Context, options: Partial<ChatOptions>): Promise<void> =>
  updateSettings(ctx, (current) => ({ ...current, chatOptions: { ...current.chatOptions, ...options } }))
