import type { SettingItem, Translate } from '@topos/core/client'

/** What the search of the settings finds on the page about writing. */
export const writingItems = (t: Translate): SettingItem[] => {
  const item = (key: string, under?: string): SettingItem => ({
    label: t(`writing.${key}`),
    description: t(key === 'presets' ? 'writing.settings.presets.description' : `writing.${key}.description`),
    under: under && t(`writing.settings.${under}`),
  })
  return [
    item('settings.model.writing'),
    item('settings.quickAsk'),
    ...['settings.autoDock', 'settings.trigger', 'settings.contextBefore', 'settings.contextAfter', 'presets'].map((key) =>
      item(key, 'quickAsk'),
    ),
    item('settings.selection'),
    item('settings.actions', 'selection'),
    item('settings.completion'),
    ...['model.completion', 'reasoning', 'length', 'context', 'timeout', 'constraints', 'rules', 'idle'].map((key) =>
      item(`settings.${key}`, 'completion'),
    ),
    item('settings.triggerDelay', 'rules'),
    item('settings.idleDelay', 'idle'),
    item('settings.idleCooldown', 'idle'),
  ]
}
