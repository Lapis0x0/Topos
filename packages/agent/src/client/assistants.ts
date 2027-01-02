import type { Context } from '@topos/cordis'
import {
  type AssistantSettings,
  ASSISTANTS_CONFIG,
  DEFAULT_ASSISTANT,
  DEFAULT_ASSISTANT_ID,
  DEFAULT_ASSISTANT_SETTINGS,
} from '../core/assistants/types.ts'

/** What is kept, with everything it leaves out; the default assistant is always in it. */
export function completeSettings(kept: Partial<AssistantSettings>): AssistantSettings {
  const settings = { ...DEFAULT_ASSISTANT_SETTINGS, ...kept }
  const hasDefault = settings.assistants.some(({ id }) => id === DEFAULT_ASSISTANT_ID)
  return hasDefault ? settings : { ...settings, assistants: [DEFAULT_ASSISTANT, ...settings.assistants] }
}

/** The settings of Topos's own agent, for React: the same object until they change. */
export function assistantSettings(ctx: Context) {
  const values = () => ctx.config.values(ASSISTANTS_CONFIG)
  let of: unknown
  let settings = DEFAULT_ASSISTANT_SETTINGS
  return {
    subscribe: (listener: () => void) => values().subscribe(listener),
    getSnapshot: () => {
      const kept = values().getSnapshot()
      if (kept !== of) {
        of = kept
        settings = completeSettings(kept as Partial<AssistantSettings>)
      }
      return settings
    },
  }
}

export async function updateAssistantSettings(ctx: Context, updater: (current: AssistantSettings) => AssistantSettings): Promise<void> {
  // as in `updateSettings`
  const { config } = ctx
  await config.ready(ASSISTANTS_CONFIG)
  const current = completeSettings(config.values(ASSISTANTS_CONFIG).getSnapshot() as Partial<AssistantSettings>)
  await config.update(ASSISTANTS_CONFIG, { ...updater(current) })
}
