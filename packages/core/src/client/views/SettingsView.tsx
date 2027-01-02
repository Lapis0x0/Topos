import { Suspense, useDeferredValue, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Context } from '@topos/cordis'
import { Button, Kbd, Row, SegmentedControl, SettingRow, Switch } from '@topos/ui'
import { toposAddress } from '../../shared/index.ts'
import { readRibbon, RIBBON_CONFIG } from '../ribbon.ts'
import { APPEARANCE_CONFIG, NOTE_SIZES, NOTE_WIDTHS, readAppearance, SCHEMES, type Appearance } from '../appearance.ts'
import { settingsAt } from '../config.ts'
import type { PageViewProps } from '../framework/views.ts'
import { hotkeyLabel, keyOfCode } from '../hotkeys.ts'
import type { Locale } from '../i18n.ts'
import { PageStatus } from '../layout/PageShell.tsx'
import { useObservable, useT } from '../ui/hooks.ts'

/** The address of a settings section: a page, or a tab of one. */
export const settingsAddress = (section?: string) => toposAddress('settings', section ?? '')

/** Go to a section: in the dialog the settings are open in, where the tabs of its page are open, or else as a page. */
export function showSettings({ workspace }: Context, section: string): void {
  const address = settingsAddress(section)
  const page = settingsAddress(section.split('/')[0])
  const open = workspace.modal.getSnapshot() ?? workspace.findTab((other) => other === page || other.startsWith(`${page}/`))
  if (!open) return void workspace.open(address)
  workspace.replaceAddress(open.id, address)
  if (!workspace.modal.getSnapshot()) workspace.showTab(open.id)
}

/**
 * `topos:settings/<section>`: every section any plugin registered, listed on
 * the left, the one the address names on the right, under its tabs if it has
 * any. Each section has an address of its own, so it can be linked, docked or reopened.
 */
export function SettingsView({ ctx, target, setAddress }: PageViewProps) {
  const t = useT(ctx)
  const sections = useObservable(ctx.settings.sections)
  const asked = settingsAt(sections, target.scheme === 'topos' ? target.path : '')
  // a section loads when it is first opened: the one before stays until it is there, so that no empty page comes between
  const { pages, page, tabs, shown } = settingsAt(sections, useDeferredValue(asked.shown?.id ?? ''))
  const body = useRef<HTMLDivElement>(null)
  const at = tabs.findIndex(({ id }) => id === shown?.id)
  const [entered, setEntered] = useState<{ id?: string; page?: string; at: number; from?: 'left' | 'right' }>({
    id: shown?.id,
    page: page?.id,
    at,
  })
  if (entered.id !== shown?.id) {
    const from = entered.page !== page?.id ? undefined : at > entered.at ? 'right' : 'left'
    setEntered({ id: shown?.id, page: page?.id, at, from })
  }
  useLayoutEffect(() => {
    // another section starts at its top
    body.current?.closest('.topos-pane-body')?.scrollTo?.({ top: 0 })
  }, [shown?.id])
  return (
    <div className="topos-settings-page">
      <nav className="topos-settings-nav" aria-label={t('core.settings.title')}>
        {pages.map((candidate) => (
          <Row
            key={candidate.id}
            title={candidate.title()}
            current={candidate === asked.page}
            data-section={candidate.id}
            role="link"
            tabIndex={0}
            onClick={() => showSettings(ctx, candidate.id)}
          />
        ))}
      </nav>
      <div ref={body} className="topos-settings-body" data-section={shown?.id}>
        {page && shown?.component ? (
          <>
            <h2 className="topos-settings-title">{page.title()}</h2>
            {tabs.length > 0 && (
              <div className="topos-settings-tabs">
                <SegmentedControl
                  label={page.title()}
                  value={asked.page === page ? asked.shown!.id : shown.id}
                  options={tabs.map(({ id, title }) => ({ value: id, label: title() }))}
                  // not a step to go back to, and the page stays as it is around its tabs
                  onChange={(id) => setAddress(settingsAddress(id))}
                />
              </div>
            )}
            <Suspense>
              <div key={shown.id} className="topos-settings-section" data-from={entered.from}>
                <shown.component ctx={shown.ctx} />
              </div>
            </Suspense>
          </>
        ) : (
          <PageStatus status="empty" icon="settings" title={t('core.settings.missing')} />
        )}
      </div>
    </div>
  )
}

/** General settings: the interface language. */
export function GeneralSettings({ ctx }: { ctx: Context }) {
  const t = useT(ctx)
  const values = useObservable(ctx.config.values('general'))
  const language = (values.language as Locale | 'auto' | undefined) ?? 'auto'
  return (
    <SettingRow label={t('core.settings.language')}>
      <SegmentedControl
        label={t('core.settings.language')}
        value={language}
        options={[
          { value: 'auto', label: t('core.settings.languageAuto') },
          { value: 'en', label: 'English' },
          { value: 'zh', label: '中文' },
        ]}
        onChange={(value) => void ctx.config.update('general', { language: value })}
      />
    </SettingRow>
  )
}

/** How the app looks: light or dark, and the size and width of a note's text. */
export function AppearanceSettings({ ctx }: { ctx: Context }) {
  const t = useT(ctx)
  const { scheme, noteSize, noteWidth } = readAppearance(useObservable(ctx.config.values(APPEARANCE_CONFIG)))
  const ribbon = readRibbon(useObservable(ctx.config.values(RIBBON_CONFIG))).shown
  const update = (patch: Partial<Appearance>) => void ctx.config.update(APPEARANCE_CONFIG, patch)
  return (
    <>
      <SettingRow label={t('core.appearance.scheme')}>
        <SegmentedControl
          label={t('core.appearance.scheme')}
          value={scheme}
          options={SCHEMES.map((value) => ({ value, label: t(`core.appearance.scheme.${value}`) }))}
          onChange={(value) => update({ scheme: value })}
        />
      </SettingRow>
      <SettingRow label={t('core.appearance.noteSize')}>
        <SegmentedControl
          label={t('core.appearance.noteSize')}
          value={String(noteSize)}
          options={NOTE_SIZES.map((value) => ({ value: String(value), label: String(value) }))}
          onChange={(value) => update({ noteSize: Number(value) as Appearance['noteSize'] })}
        />
      </SettingRow>
      {/* the notes are behind this page: show here what the size does */}
      <p className="topos-note-sample">{t('core.appearance.sample')}</p>
      <SettingRow label={t('core.appearance.noteWidth')}>
        <SegmentedControl
          label={t('core.appearance.noteWidth')}
          value={noteWidth}
          options={NOTE_WIDTHS.map((value) => ({ value, label: t(`core.appearance.noteWidth.${value}`) }))}
          onChange={(value) => update({ noteWidth: value })}
        />
      </SettingRow>
      <SettingRow label={t('core.ribbon.show')} description={t('core.ribbon.description')}>
        <Switch label={t('core.ribbon.show')} checked={ribbon} onChange={(shown) => void ctx.config.update(RIBBON_CONFIG, { shown })} />
      </SettingRow>
    </>
  )
}

/** Plugins: switch each optional plugin on or off. */
export function PluginSettings({ ctx }: { ctx: Context }) {
  const t = useT(ctx)
  useObservable(ctx.config.values('plugins'))
  useObservable(ctx.plugins.loaded)
  if (ctx.plugins.catalog.length === 0) return <p className="topos-setting-description">{t('core.settings.noPlugins')}</p>
  return (
    <>
      {ctx.plugins.catalog.map((plugin) => (
        <SettingRow key={plugin.id} label={plugin.title()} description={plugin.description?.()}>
          <Switch
            label={plugin.title()}
            data-plugin={plugin.id}
            checked={ctx.plugins.isEnabled(plugin.id)}
            onChange={(checked) => void ctx.plugins.setEnabled(plugin.id, checked)}
          />
        </SettingRow>
      ))}
    </>
  )
}

const MODIFIERS = new Set(['Meta', 'Control', 'Shift', 'Alt'])

/** The hotkey a key press spells, or undefined for a lone modifier. */
function hotkeyOfEvent(event: KeyboardEvent): string | undefined {
  if (MODIFIERS.has(event.key)) return undefined
  const mac = /Mac|iPhone|iPad/.test(navigator.platform)
  const parts: string[] = []
  if (mac ? event.metaKey : event.ctrlKey) parts.push('Mod')
  if (mac && event.ctrlKey) parts.push('Ctrl')
  if (event.altKey) parts.push('Alt')
  if (event.shiftKey) parts.push('Shift')
  const key = keyOfCode(event.code)?.toUpperCase() ?? (event.key.length === 1 ? event.key.toUpperCase() : event.key)
  return [...parts, key].join('+')
}

/** Hotkeys: every action's key, which the person can change, remove or reset. Keys taken twice are marked. */
export function HotkeySettings({ ctx }: { ctx: Context }) {
  const t = useT(ctx)
  const actions = useObservable(ctx.actions.list)
  const overrides = useObservable(ctx.actions.overrides)
  const [recording, setRecording] = useState<string | null>(null)
  const lost = new Map(ctx.actions.conflicts().map((conflict) => [conflict.lost, conflict.kept]))

  useEffect(() => {
    if (!recording) return
    const onKey = (event: KeyboardEvent) => {
      event.preventDefault()
      event.stopPropagation()
      if (event.key === 'Escape') return setRecording(null)
      const hotkey = hotkeyOfEvent(event)
      if (!hotkey) return
      setRecording(null)
      void ctx.config.update('hotkeys', { [recording]: hotkey })
    }
    // captured before the window's own hotkeys see the key
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [ctx, recording])

  const titled = actions.map((action) => ({ action, title: action.title({ targets: [] }) })).sort((a, b) => a.title.localeCompare(b.title))
  return (
    <div className="topos-hotkeys" role="list">
      {titled.map(({ action, title }) => {
        const hotkey = ctx.actions.hotkeyOf(action)
        const own = Object.hasOwn(overrides, action.id) && overrides[action.id] !== undefined
        const takenBy = lost.get(action.id)
        return (
          <div key={action.id} className="topos-hotkey" role="listitem" data-action={action.id}>
            <div className="topos-setting-text">
              <div className="topos-setting-label">{title}</div>
              {takenBy && (
                <div className="topos-setting-description" data-tone="danger">
                  {t('core.hotkeys.taken', { name: ctx.actions.get(takenBy)?.title({ targets: [] }) ?? takenBy })}
                </div>
              )}
            </div>
            {recording === action.id ? (
              <span className="topos-hotkey-recording">{t('core.hotkeys.recording')}</span>
            ) : (
              hotkey && <Kbd>{hotkeyLabel(hotkey)}</Kbd>
            )}
            <Button size="sm" variant="ghost" onClick={() => setRecording(action.id)}>
              {t('core.hotkeys.change')}
            </Button>
            {own && (
              <Button size="sm" variant="ghost" onClick={() => void ctx.config.update('hotkeys', { [action.id]: undefined })}>
                {t('core.hotkeys.reset')}
              </Button>
            )}
          </div>
        )
      })}
    </div>
  )
}
