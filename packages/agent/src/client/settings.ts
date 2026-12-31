import type { Context } from '@topos/cordis'
import { DEFAULT_SETTINGS, type ChatSettings } from '../settings/settings.ts'

/** The vault configuration namespace of the chat, `.topos/config/agent.json`. */
export const AGENT_CONFIG = 'agent'

export const readSettings = (ctx: Context): ChatSettings => ctx.config.get(AGENT_CONFIG, DEFAULT_SETTINGS)

export async function updateSettings(ctx: Context, updater: (current: ChatSettings) => ChatSettings): Promise<void> {
  await ctx.config.ready(AGENT_CONFIG)
  await ctx.config.update(AGENT_CONFIG, { ...updater(readSettings(ctx)) })
}
