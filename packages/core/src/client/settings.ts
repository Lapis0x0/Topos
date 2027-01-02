import { Service, type Context } from '@topos/cordis'
import type { IconSource } from '@topos/ui'
import type { ComponentType } from 'react'
import { callerContext, inspectRegistrations, toposAddress } from '../shared/index.ts'
import type { Translate } from './i18n.ts'
import { isSettings } from './layout/persist.ts'
import { Observable } from './store.ts'

declare module '@topos/cordis' {
  interface Context {
    settings: Settings
  }
}

/** A setting as the search finds it. */
export interface SettingItem {
  /** The `label` of its `SettingRow`, or the `title` of its `SettingCard`: what leads to it on the page. */
  label: string
  description?: string
  /** The label of the switch that brings it onto the page, led to while it is not there. */
  under?: string
}

export interface SettingsSectionProps {
  ctx: Context
  /** The label of the setting that was searched for, when the section keeps some of them folded away. */
  sought?: string
}

export interface SettingsSection {
  /** `<page>`, or `<page>/<tab>` for a tab of a page any plugin registered. */
  id: string
  /** Given a translator, it answers in that one's language: the search knows a section by both names. */
  title: (t?: Translate) => string
  /** Of a page, for the list of them. */
  icon?: IconSource
  /** Where a page is listed: with the app's own options, or with those of the plugins. Default `plugins`. */
  group?: SettingsGroup
  /** Left out by a page that is only its tabs. Give one from `lazy`, so that the app starts without it. */
  component?: ComponentType<SettingsSectionProps>
  /** What the search finds in it, asked for each time. */
  items?: (t: Translate) => readonly SettingItem[]
  /** Lower comes first, among the pages or among the tabs of its page. Default 0. */
  order?: number
}

export const SETTINGS_GROUPS = ['options', 'plugins'] as const
export type SettingsGroup = (typeof SETTINGS_GROUPS)[number]

export interface RegisteredSection extends SettingsSection {
  ctx: Context
}

/** What a settings address leads to: its page, the tabs of that page, and the one of them that is shown. */
export function settingsAt(sections: readonly RegisteredSection[], path: string) {
  const pages = sections.filter(({ id }) => !id.includes('/'))
  const pageId = path.split('/')[0] || pages[0]?.id
  const page = pages.find(({ id }) => id === pageId)
  const tabs = page ? sections.filter(({ id }) => id.startsWith(`${page.id}/`)) : []
  return { pages, page, tabs, shown: tabs.find(({ id }) => id === path) ?? tabs[0] ?? page }
}

export interface FoundSetting {
  /** The section it is in. */
  section: string
  /** The names of that section's page and tab. */
  path: readonly string[]
  label: string
  /** The setting to lead to; absent when it is the section itself that was found. */
  item?: SettingItem
}

/**
 * The settings every word of `query` is in, by name and explanation, the best
 * first. `own` is the language they are shown in; `others` are looked through
 * too, so that a name known from elsewhere finds its setting.
 */
export function searchSettings(sections: readonly RegisteredSection[], query: string, own: Translate, others: readonly Translate[]) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length === 0) return []
  const languages = [own, ...others]
  const found: (FoundSetting & { rank: number })[] = []
  const look = (candidate: FoundSetting, names: readonly string[], explanations: readonly string[], around: readonly string[]) => {
    const name = names.join('\n').toLowerCase()
    const text = `${name}\n${explanations.join('\n').toLowerCase()}`
    const all = `${text}\n${around.join('\n').toLowerCase()}`
    // the section's name narrows the search down, and finds nothing by itself
    if (!words.every((word) => all.includes(word)) || !words.some((word) => text.includes(word))) return
    const rank = names.some((name) => name.toLowerCase().startsWith(words[0]!)) ? 0 : words.every((word) => name.includes(word)) ? 1 : 2
    found.push({ ...candidate, rank })
  }
  const pages = sections.filter(({ id }) => !id.includes('/'))
  for (const page of pages) {
    const tabs = sections.filter(({ id }) => id.startsWith(`${page.id}/`))
    for (const section of [page, ...tabs]) {
      const parts = section === page ? [page] : [page, section]
      const path = parts.map(({ title }) => title(own))
      const around = languages.flatMap((t) => parts.map(({ title }) => title(t)))
      look(
        { section: section.id, path: path.slice(0, -1), label: path.at(-1)! },
        languages.map((t) => section.title(t)),
        [],
        around,
      )
      const items = languages.map((t) => section.items?.(t) ?? [])
      items[0]!.forEach((item, i) => {
        // two of one name lead to the same place
        if (items[0]!.findIndex(({ label }) => label === item.label) < i) return
        const same = items.map((list) => list[i]!)
        look(
          { section: section.id, path, label: item.label, item },
          same.map(({ label }) => label),
          same.map(({ description = '' }) => description),
          around,
        )
      })
    }
  }
  return found.sort((a, b) => a.rank - b.rank).map(({ rank: _, ...rest }): FoundSetting => rest)
}

export interface SettingsConfig {
  /** Shows them in a window of their own, where there is one. Else they open in a dialog over the page. */
  window?: (section: string) => void
}

/** The sections of the settings (`ctx.settings`), registered by any plugin. `showSettings` opens them. */
export class Settings extends Service {
  readonly sections = new Observable<readonly RegisteredSection[]>([])
  /** The section looked at last, for when they are opened without naming one. */
  last = ''

  constructor(
    ctx: Context,
    readonly config: SettingsConfig = {},
  ) {
    super(ctx, 'settings')
  }

  [inspectRegistrations]() {
    return this.sections.getSnapshot().map((s) => s.id)
  }

  /** Add a section. Returns a disposer; unloading the caller also removes it. */
  register(section: SettingsSection): () => void {
    const entry: RegisteredSection = { ...section, ctx: callerContext(this.ctx) }
    return this.ctx.effect(() => {
      const sorted = [...this.sections.getSnapshot(), entry].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
      this.sections.set(sorted)
      return () => this.sections.set(this.sections.getSnapshot().filter((s) => s !== entry))
    }, `settings.register(${section.id})`) as () => void
  }
}

/** The address of a settings section: a page, or a tab of one. */
export const settingsAddress = (section: string) => toposAddress('settings', section)

/**
 * Show the settings, at a section and a setting in it if asked: the one way
 * to them. Where they are open already they go there, and no second one opens.
 */
export function showSettings({ settings, workspace }: Context, section = '', item?: SettingItem): void {
  if (settings.config.window) return settings.config.window(section)
  const open = workspace.modal.getSnapshot()
  let id = open && isSettings(open.address) ? open.id : undefined
  // where they were last may have gone with its plugin
  const last = settingsAt(settings.sections.getSnapshot(), settings.last).page ? settings.last : ''
  if (id === undefined) id = workspace.openModal(settingsAddress(section || last))
  else if (section) workspace.replaceAddress(id, settingsAddress(section))
  if (item) workspace.reveal(id, { setting: item })
}
