import type { SettingItem, Translate } from '@topos/core/client'

/** The settings folded away under "advanced", each explained by the text named after it. */
export const ADVANCED = ['indexPdf', 'chunkSize', 'minSimilarity', 'limit', 'concurrency'] as const

/** What the search of the settings finds on this page. */
export const knowledgeItems = (t: Translate): SettingItem[] => {
  const item = (label: string, description: string) => ({ label: t(`knowledge.${label}`), description: t(`knowledge.${description}`) })
  return [
    item('title', 'settings.desc'),
    item('embeddingModelShelf', 'embeddingModelShelfDesc'),
    ...ADVANCED.map((key) => item(key, `${key}Desc`)),
  ]
}
