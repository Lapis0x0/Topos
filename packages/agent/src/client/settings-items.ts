import type { SettingItem, Translate } from '@topos/core/client'
import { SNIPPETS_PATH } from '../core/snippets/snippets.ts'

/**
 * What the search of the settings finds on the pages about models, agents and
 * the chat. Most settings are explained by the text named after them.
 */
const finder =
  (t: Translate) =>
  (key: string, { under, about = `${key}Description` }: { under?: string; about?: string } = {}): SettingItem => ({
    label: t(`agent.${key}`),
    description: about && t(`agent.${about}`),
    under: under && t(`agent.${under}`),
  })

export const modelItems = (t: Translate): SettingItem[] => {
  const item = finder(t)
  return [
    { label: t('models.providers.title'), description: t('models.providers.about') },
    item('settings.defaults.chat'),
    item('settings.defaults.chatTitle'),
    item('settings.autoTitle'),
    item('settings.titlePrompt', { under: 'settings.autoTitle' }),
    item('settings.defaults.timeout'),
    item('settings.systemPrompt'),
  ]
}

export const agentItems = (t: Translate): SettingItem[] => {
  const item = finder(t)
  const notice = 'settings.notifications'
  return [
    item('assistants.tools', { about: 'assistants.capabilitiesDescription' }),
    item('assistants.skills', { about: 'assistants.capabilitiesDescription' }),
    item('assistants.title', { about: 'assistants.description' }),
    item('assistants.compaction'),
    item('assistants.threshold', { under: 'assistants.compaction' }),
    item(`${notice}.enabled`),
    ...['channel', 'timing', 'approval', 'completed'].map((key) => item(`${notice}.${key}`, { under: `${notice}.enabled` })),
    item('settings.clis'),
  ]
}

export const otherItems = (t: Translate): SettingItem[] =>
  ['enterNewline', 'mentions', 'responseInfo', 'scale', 'exportThinking', 'exportToolCalls']
    .map((key) => finder(t)(`settings.${key}`))
    .concat({ ...finder(t)('settings.snippets'), description: t('agent.settings.snippetsDescription', { path: SNIPPETS_PATH }) })
