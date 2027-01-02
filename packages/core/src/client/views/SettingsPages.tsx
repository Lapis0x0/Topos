import { useEffect, useState } from 'react'
import type { Context } from '@topos/cordis'
import { Button, IconButton, SearchField, SegmentedControl, SettingCard, SettingRow, Switch } from '@topos/ui'
import type { DesktopUpdateState } from '../../shared/desktop.ts'
import { PLUGINS_CONFIG } from '../../shared/plugins.ts'
import { APPEARANCE_CONFIG, NOTE_SIZES, NOTE_WIDTHS, readAppearance, SCHEMES, type Appearance } from '../appearance.ts'
import { hotkeyLabel, keyOfCode } from '../hotkeys.ts'
import type { Locale } from '../i18n.ts'
import { readRibbon, RIBBON_CONFIG } from '../ribbon.ts'
import { naming } from '../framework/PluginAbsent.tsx'
import type { OptionalPlugin } from '../plugins.ts'
import { showSettings, type SettingsSectionProps } from '../settings.ts'
import { useObservable, useT } from '../ui/hooks.ts'

const PROJECT = 'https://github.com/Lapis0x0/Topos'

/** What runs here and on which notes, the interface language, and where to ask. */
export function GeneralSettings({ ctx }: SettingsSectionProps) {
  const t = useT(ctx)
  const values = useObservable(ctx.config.values('general'))
  const language = (values.language as Locale | 'auto' | undefined) ?? 'auto'
  return (
    <>
      <SettingCard>
        <VersionSetting ctx={ctx} />
        <VaultSetting ctx={ctx} />
        <SettingRow label={t('core.settings.language')} description={t('core.settings.language.about')}>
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
      </SettingCard>
      <SettingCard>
        <SettingRow label={t('core.settings.help')} description={t('core.settings.help.about')}>
          <Button size="sm" onClick={() => window.open(`${PROJECT}#readme`, '_blank', 'noopener')}>
            {t('core.settings.help.read')}
          </Button>
          <Button size="sm" onClick={() => window.open(`${PROJECT}/issues`, '_blank', 'noopener')}>
            {t('core.settings.help.report')}
          </Button>
        </SettingRow>
      </SettingCard>
    </>
  )
}

/** Which Topos this is, and whether a newer one waits. Only the desktop app is replaced by itself. */
function VersionSetting({ ctx }: { ctx: Context }) {
  const t = useT(ctx)
  const desktop = window.toposDesktop
  const [state, setState] = useState<DesktopUpdateState>()
  useEffect(() => {
    if (!desktop) return
    let stale = false
    const ask = () => void desktop.updateState().then((next) => !stale && setState(next))
    ask()
    const off = desktop.onUpdate(ask)
    return () => {
      stale = true
      off()
    }
  }, [desktop])
  if (!desktop) return null
  const about = !state
    ? ''
    : t(
        state.restartNeeded
          ? 'core.settings.version.restart'
          : state.waiting
            ? 'core.settings.version.waiting'
            : state.build
              ? 'core.settings.version.latest'
              : 'core.settings.version.source',
      )
  return (
    <SettingRow
      name={t('core.settings.version')}
      label={t('core.settings.version.name', { version: desktop.version })}
      description={[about, state?.build && t('core.settings.version.build', { build: state.build.slice(0, 8) })].filter(Boolean).join(' ')}
    >
      {state?.restartNeeded ? (
        <Button size="sm" variant="primary" onClick={() => void desktop.restart()}>
          {t('core.command.restart')}
        </Button>
      ) : (
        state?.waiting &&
        desktop.settings && (
          <Button size="sm" variant="primary" onClick={() => void desktop.settings!.updateNow()}>
            {t('core.settings.version.now')}
          </Button>
        )
      )}
    </SettingRow>
  )
}

/** The vault these settings belong to. Only the desktop app knows where it is, and others. */
function VaultSetting({ ctx }: { ctx: Context }) {
  const t = useT(ctx)
  const desktop = window.toposDesktop
  const [name, setName] = useState('')
  const [path, setPath] = useState('')
  useEffect(() => {
    let stale = false
    void ctx.remote
      .service('vaultInfo')
      .name()
      .then((value) => !stale && setName(value))
    void desktop?.settings?.vault().then((value) => !stale && setPath(value))
    return () => {
      stale = true
    }
  }, [ctx, desktop])
  return (
    <SettingRow
      name={t('core.settings.vault')}
      label={name ? t('core.settings.vault.name', { name }) : t('core.settings.vault')}
      description={path || t('core.settings.vault.about')}
    >
      {desktop?.settings && (
        <Button size="sm" onClick={() => void desktop.settings!.revealVault()}>
          {t(desktop.platform === 'darwin' ? 'core.settings.vault.finder' : 'core.settings.vault.folder')}
        </Button>
      )}
      {desktop && (
        <Button size="sm" onClick={() => void desktop.openManager()}>
          {t('core.settings.vault.manage')}
        </Button>
      )}
    </SettingRow>
  )
}

/** How the app looks: light or dark, the size and width of a note's text, and the ribbon. */
export function AppearanceSettings({ ctx }: SettingsSectionProps) {
  const t = useT(ctx)
  const { scheme, noteSize, noteWidth } = readAppearance(useObservable(ctx.config.values(APPEARANCE_CONFIG)))
  const ribbon = readRibbon(useObservable(ctx.config.values(RIBBON_CONFIG))).shown
  const update = (patch: Partial<Appearance>) => void ctx.config.update(APPEARANCE_CONFIG, patch)
  return (
    <>
      <SettingCard>
        <SettingRow label={t('core.appearance.scheme')} description={t('core.appearance.scheme.about')}>
          <SegmentedControl
            label={t('core.appearance.scheme')}
            value={scheme}
            options={SCHEMES.map((value) => ({ value, label: t(`core.appearance.scheme.${value}`) }))}
            onChange={(value) => update({ scheme: value })}
          />
        </SettingRow>
      </SettingCard>
      <SettingCard title={t('core.appearance.notes')}>
        <SettingRow label={t('core.appearance.noteSize')} description={t('core.appearance.noteSize.about')}>
          <SegmentedControl
            label={t('core.appearance.noteSize')}
            value={String(noteSize)}
            options={NOTE_SIZES.map((value) => ({ value: String(value), label: String(value) }))}
            onChange={(value) => update({ noteSize: Number(value) as Appearance['noteSize'] })}
          />
        </SettingRow>
        {/* the notes are behind this page: show here what the size does */}
        <p className="topos-note-sample">{t('core.appearance.sample')}</p>
        <SettingRow label={t('core.appearance.noteWidth')} description={t('core.appearance.noteWidth.about')}>
          <SegmentedControl
            label={t('core.appearance.noteWidth')}
            value={noteWidth}
            options={NOTE_WIDTHS.map((value) => ({ value, label: t(`core.appearance.noteWidth.${value}`) }))}
            onChange={(value) => update({ noteWidth: value })}
          />
        </SettingRow>
      </SettingCard>
      <SettingCard title={t('core.appearance.interface')}>
        <SettingRow label={t('core.ribbon.show')} description={t('core.ribbon.show.about')}>
          <Switch label={t('core.ribbon.show')} checked={ribbon} onChange={(shown) => void ctx.config.update(RIBBON_CONFIG, { shown })} />
        </SettingRow>
      </SettingCard>
    </>
  )
}

/** The words of a query, all of which something has to have in it to be shown. */
const wordsOf = (query: string) => query.toLowerCase().split(/\s+/).filter(Boolean)

/** Above a long list: a field that narrows it down by name, and which kinds of entries it shows. */
function ListFilter<T extends string>({
  ctx,
  label,
  query,
  onQuery,
  by,
  value,
  options,
  onChange,
}: {
  ctx: Context
  label: string
  query: string
  onQuery(query: string): void
  by: string
  value: T
  options: readonly { value: T; label: string }[]
  onChange(value: T): void
}) {
  const t = useT(ctx)
  return (
    <div className="topos-list-filter">
      <SearchField
        label={label}
        placeholder={label}
        clearLabel={t('core.settings.searchClear')}
        value={query}
        onChange={onQuery}
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || !query) return
          event.preventDefault()
          onQuery('')
        }}
      />
      <SegmentedControl<T> label={by} value={value} options={options} onChange={onChange} />
    </div>
  )
}

/** A filter's state. What was searched for in the settings is not to be filtered out. */
function useListFilter<T extends string>(sought: string | undefined, all: T) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<T>(all)
  const [led, setLed] = useState(sought)
  if (led !== sought) {
    setLed(sought)
    setQuery('')
    setFilter(all)
  }
  return { query, setQuery, filter, setFilter }
}

const PLUGIN_FILTERS = ['all', 'on', 'off'] as const
type PluginFilter = (typeof PLUGIN_FILTERS)[number]

/** So many plugins are seen at a glance, without a filter. */
const AT_A_GLANCE = 8

/** Plugins: switch each optional plugin on or off, and the way to its settings. */
export function PluginSettings({ ctx, sought }: SettingsSectionProps) {
  const t = useT(ctx)
  useObservable(ctx.config.values(PLUGINS_CONFIG))
  const states = useObservable(ctx.plugins.states)
  const { query, setQuery, filter, setFilter } = useListFilter<PluginFilter>(sought, 'all')
  const { catalog } = ctx.plugins
  const words = wordsOf(query)
  const shown = catalog.filter(
    ({ id, title, description }) =>
      (filter === 'all' || ctx.plugins.isEnabled(id) === (filter === 'on')) &&
      words.every((word) => `${title()}\n${description?.() ?? ''}`.toLowerCase().includes(word)),
  )
  const change = async (plugin: OptionalPlugin, on: boolean) => {
    const work = on ? [] : ctx.plugins.underway(plugin.id)
    const sure =
      work.length === 0 ||
      (await ctx.dialogs.confirm({
        title: naming(t, 'core.plugins.disable', plugin),
        message: t('core.plugins.disable.stops', { work: work.join('') }),
        confirmLabel: t('core.plugins.disable.confirm'),
      }))
    if (sure) await ctx.plugins.setEnabled(plugin.id, on)
  }
  return (
    <>
      {catalog.length > AT_A_GLANCE && (
        <ListFilter<PluginFilter>
          ctx={ctx}
          label={t('core.plugins.filter')}
          query={query}
          onQuery={setQuery}
          by={t('core.plugins.filterBy')}
          value={filter}
          options={PLUGIN_FILTERS.map((value) => ({ value, label: t(`core.plugins.filter.${value}`) }))}
          onChange={setFilter}
        />
      )}
      <SettingCard description={t('core.settings.plugins.about')}>
        {shown.length === 0 && (
          <p className="topos-setting-empty">{t(catalog.length === 0 ? 'core.settings.noPlugins' : 'core.plugins.none')}</p>
        )}
        {shown.map((plugin) => (
          <SettingRow
            key={plugin.id}
            icon={plugin.icon}
            label={plugin.title()}
            description={states.get(plugin.id) === 'failed' ? naming(t, 'core.placeholder.failed', plugin) : plugin.description?.()}
          >
            {plugin.settings !== undefined && states.get(plugin.id) === 'on' && (
              <IconButton
                icon="settings"
                size="sm"
                label={naming(t, 'core.plugins.settings', plugin)}
                onClick={() => showSettings(ctx, plugin.settings)}
              />
            )}
            <Switch
              label={plugin.title()}
              data-plugin={plugin.id}
              checked={ctx.plugins.isEnabled(plugin.id)}
              onChange={(checked) => void change(plugin, checked)}
            />
          </SettingRow>
        ))}
      </SettingCard>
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

const HOTKEY_FILTERS = ['all', 'assigned', 'changed', 'conflict'] as const
type HotkeyFilter = (typeof HOTKEY_FILTERS)[number]

/** Hotkeys: every action's key, which the person can change, remove or reset. Keys taken twice are marked. */
export function HotkeySettings({ ctx, sought }: SettingsSectionProps) {
  const t = useT(ctx)
  const actions = useObservable(ctx.actions.list)
  const overrides = useObservable(ctx.actions.overrides)
  const [recording, setRecording] = useState<string | null>(null)
  const { query, setQuery, filter, setFilter } = useListFilter<HotkeyFilter>(sought, 'all')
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

  const words = wordsOf(query)
  const all = actions
    .map((action) => {
      const hotkey = ctx.actions.hotkeyOf(action)
      return {
        id: action.id,
        title: action.title({ targets: [] }),
        keys: hotkey && hotkeyLabel(hotkey),
        changed: Object.hasOwn(overrides, action.id) && overrides[action.id] !== undefined,
        takenBy: lost.get(action.id),
      }
    })
    .sort((a, b) => a.title.localeCompare(b.title))
  const passes = {
    all: () => true,
    assigned: ({ keys }: (typeof all)[number]) => keys !== undefined,
    changed: ({ changed }: (typeof all)[number]) => changed,
    conflict: ({ takenBy }: (typeof all)[number]) => takenBy !== undefined,
  }[filter]
  const shown = all.filter(
    (entry) => passes(entry) && words.every((word) => `${entry.title}\n${entry.keys ?? ''}`.toLowerCase().includes(word)),
  )
  // conflicts are only worth a button while there are any
  const filters = HOTKEY_FILTERS.filter((by) => by !== 'conflict' || by === filter || lost.size > 0)
  return (
    <>
      <ListFilter<HotkeyFilter>
        ctx={ctx}
        label={t('core.hotkeys.filter')}
        query={query}
        onQuery={setQuery}
        by={t('core.hotkeys.filterBy')}
        value={filter}
        options={filters.map((value) => ({ value, label: t(`core.hotkeys.filter.${value}`) }))}
        onChange={setFilter}
      />
      <SettingCard>
        {shown.length === 0 && <p className="topos-setting-empty">{t('core.hotkeys.none')}</p>}
        <div className="topos-hotkeys" role="list">
          {shown.map(({ id, title, keys, changed, takenBy }) => (
            <div key={id} className="topos-hotkey topos-setting" role="listitem" data-action={id} data-setting={title}>
              <div className="topos-setting-text">
                <div className="topos-setting-label">{title}</div>
                {takenBy && (
                  <div className="topos-setting-description" data-tone="danger">
                    {t('core.hotkeys.taken', { name: ctx.actions.get(takenBy)?.title({ targets: [] }) ?? takenBy })}
                  </div>
                )}
              </div>
              <div className="topos-hotkey-actions">
                {changed && (
                  <IconButton
                    icon="undo"
                    size="sm"
                    label={t('core.hotkeys.reset')}
                    onClick={() => void ctx.config.update('hotkeys', { [id]: undefined })}
                  />
                )}
                {keys && (
                  <IconButton
                    icon="close"
                    size="sm"
                    label={t('core.hotkeys.remove')}
                    onClick={() => void ctx.config.update('hotkeys', { [id]: null })}
                  />
                )}
              </div>
              <button
                type="button"
                className="topos-hotkey-keys"
                data-recording={recording === id || undefined}
                data-set={keys ? '' : undefined}
                aria-label={keys ? `${t('core.hotkeys.change')} ${keys}` : t('core.hotkeys.change')}
                title={t('core.hotkeys.change')}
                onClick={() => setRecording(recording === id ? null : id)}
              >
                {recording === id ? t('core.hotkeys.recording') : (keys ?? t('core.hotkeys.add'))}
              </button>
            </div>
          ))}
        </div>
      </SettingCard>
    </>
  )
}
