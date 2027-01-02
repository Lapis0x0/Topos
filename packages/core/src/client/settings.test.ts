import { expect, it } from 'vitest'
import { Context } from '@topos/cordis'
import { searchSettings, Settings, settingsAt, type SettingItem } from './settings.ts'
import { translate, type Translate } from './i18n.ts'

it('leads a settings address to a page, or to a tab of one', async () => {
  const root = new Context()
  await root.use(Settings)
  const component = () => null
  root.settings.register({ id: 'ai/others', title: () => '', component, order: 9 })
  root.settings.register({ id: 'ai', title: () => '', order: 1 })
  root.settings.register({ id: 'ai/models', title: () => '', component })
  root.settings.register({ id: 'general', title: () => '', component })
  const at = (path: string) => {
    const { pages, page, tabs, shown } = settingsAt(root.settings.sections.getSnapshot(), path)
    return { pages: pages.map(({ id }) => id), page: page?.id, tabs: tabs.map(({ id }) => id), shown: shown?.id }
  }
  const ai = { pages: ['general', 'ai'], page: 'ai', tabs: ['ai/models', 'ai/others'] }
  expect(at('ai')).toEqual({ ...ai, shown: 'ai/models' })
  expect(at('ai/others')).toEqual({ ...ai, shown: 'ai/others' })
  // a tab of a plugin that is switched off
  expect(at('ai/gone')).toEqual({ ...ai, shown: 'ai/models' })
  expect(at('')).toMatchObject({ page: 'general', tabs: [], shown: 'general' })
  expect(at('gone').shown).toBeUndefined()
})

it('finds settings by name and explanation, in either language', async () => {
  const messages = {
    en: { ai: 'AI', writing: 'Writing', look: 'Appearance', size: 'Text size', sizeAbout: 'Of notes', length: 'Length', off: 'Off' },
    zh: { ai: 'AI', writing: '写作', look: '外观', size: '正文字号', sizeAbout: '笔记的大小', length: '补全长度', off: '关闭' },
  }
  const t =
    (locale: 'en' | 'zh'): Translate =>
    (key) =>
      translate([messages], locale, key)
  const items =
    (...keys: string[]) =>
    (t: Translate): SettingItem[] =>
      keys.map((key) => ({ label: t(key), description: key === 'size' ? t('sizeAbout') : undefined }))
  const root = new Context()
  await root.use(Settings)
  const title = (key: string) => (own?: Translate) => (own ?? t('zh'))(key)
  root.settings.register({ id: 'look', title: title('look'), component: () => null, items: items('size') })
  root.settings.register({ id: 'ai', title: title('ai'), order: 1 })
  root.settings.register({ id: 'ai/writing', title: title('writing'), component: () => null, items: items('length', 'off', 'length') })
  const find = (query: string) =>
    searchSettings(root.settings.sections.getSnapshot(), query, t('zh'), [t('en')]).map(({ path, label }) => [...path, label].join('/'))

  expect(find('字号')).toEqual(['外观/正文字号'])
  expect(find('TEXT size')).toEqual(['外观/正文字号'])
  // by what it explains, after what is named so
  expect(find('大小')).toEqual(['外观/正文字号'])
  expect(find('appearance')).toEqual(['外观'])
  // the section narrows down, and does not bring everything in it
  expect(find('写作')).toEqual(['AI/写作'])
  expect(find('写作 补全')).toEqual(['AI/写作/补全长度'])
  expect(find('外观 补全')).toEqual([])
  expect(find('  ')).toEqual([])
})
