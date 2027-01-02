import type { SettingItem, Translate } from '@topos/core/client'

/** What the search of the settings finds on the whiteboard's page. */
export const cacheItems = (t: Translate): SettingItem[] =>
  ['used', 'limit', 'clear'].map((key) => ({
    label: t(`whiteboard.settings.cache.${key}`),
    description: t(`whiteboard.settings.cache.${key}About`),
  }))
