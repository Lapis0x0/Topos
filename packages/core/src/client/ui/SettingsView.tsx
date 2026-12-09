import type { Context } from '@topos/cordis'
import type { Locale } from '../i18n.ts'
import { useObservable, useT } from './hooks.ts'

/** Every registered settings section, in order. */
export function SettingsView({ ctx }: { ctx: Context }) {
  const sections = useObservable(ctx.settings.sections)
  useT(ctx)
  return (
    <div className="topos-settings">
      {sections.map((section) => (
        <section key={section.id} className="topos-settings-section" data-section={section.id}>
          <h3 className="topos-settings-title">{section.title()}</h3>
          <section.component ctx={section.ctx} />
        </section>
      ))}
    </div>
  )
}

/** A labelled row with a control on the right. */
export function SettingRow({ label, description, children }: { label: string; description?: string; children: React.ReactNode }) {
  return (
    <label className="topos-setting">
      <span className="topos-setting-text">
        <span className="topos-setting-label">{label}</span>
        {description && <span className="topos-setting-description">{description}</span>}
      </span>
      {children}
    </label>
  )
}

/** General settings: the interface language. */
export function GeneralSettings({ ctx }: { ctx: Context }) {
  const t = useT(ctx)
  const values = useObservable(ctx.config.values('general'))
  const language = (values.language as Locale | 'auto' | undefined) ?? 'auto'
  return (
    <SettingRow label={t('core.settings.language')}>
      <select
        className="topos-select"
        value={language}
        onChange={(event) => void ctx.config.update('general', { language: event.target.value })}
      >
        <option value="auto">{t('core.settings.languageAuto')}</option>
        <option value="en">English</option>
        <option value="zh">中文</option>
      </select>
    </SettingRow>
  )
}

/** Plugins: switch each optional plugin on or off. */
export function PluginSettings({ ctx }: { ctx: Context }) {
  const t = useT(ctx)
  useObservable(ctx.config.values('plugins'))
  const loaded = useObservable(ctx.plugins.loaded)
  if (ctx.plugins.catalog.length === 0) return <p className="topos-setting-description">{t('core.settings.noPlugins')}</p>
  return (
    <>
      {ctx.plugins.catalog.map((plugin) => (
        <SettingRow key={plugin.id} label={plugin.title()} description={plugin.description?.()}>
          <input
            type="checkbox"
            className="topos-toggle"
            data-plugin={plugin.id}
            checked={ctx.plugins.isEnabled(plugin.id)}
            data-loaded={loaded.has(plugin.id)}
            onChange={(event) => void ctx.plugins.setEnabled(plugin.id, event.target.checked)}
          />
        </SettingRow>
      ))}
    </>
  )
}
