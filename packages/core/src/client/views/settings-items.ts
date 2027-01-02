import type { Context } from '@topos/cordis'
import type { Translate } from '../i18n.ts'
import type { SettingItem } from '../settings.ts'

/** What the search finds in core's own sections (`SettingsPages.tsx`). */

const named = (t: Translate, label: string): SettingItem => ({ label: t(label), description: t(`${label}.about`) })

export const generalItems = (t: Translate) =>
  [...(hasDesktop() ? ['core.settings.version'] : []), 'core.settings.vault', 'core.settings.language', 'core.settings.help'].map((key) =>
    named(t, key),
  )

const hasDesktop = () => typeof window !== 'undefined' && window.toposDesktop !== undefined

export const appearanceItems = (t: Translate) =>
  ['core.appearance.scheme', 'core.appearance.noteSize', 'core.appearance.noteWidth', 'core.ribbon.show'].map((key) => named(t, key))

export const pluginItems = (ctx: Context): SettingItem[] =>
  ctx.plugins.catalog.map(({ title, description }) => ({ label: title(), description: description?.() }))

export const hotkeyItems = (ctx: Context): SettingItem[] =>
  ctx.actions.list.getSnapshot().map((action) => ({ label: action.title({ targets: [] }) }))
