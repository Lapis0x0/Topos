import { useState } from 'react'
import type { Context } from '@topos/cordis'
import { SettingRow, useObservable, useT } from '@topos/core/client'
import { Card, editModels, modelFor, ModelSelect, ProvidersSection, refOf, useModelsConfig, type ModelSlot } from '@topos/models/client'
import { TitleSettings } from './preferences/TitleSettings.tsx'
import { AGENT_CONFIG, settingsIn, updateSettings } from './settings.ts'

/** The models everything about AI takes its answers from, and what every conversation begins with. */
export function ModelSettings({ ctx }: { ctx: Context }) {
  const t = useT(ctx)
  const models = useModelsConfig(ctx)
  const chat = modelFor(models, 'chat')
  const { systemPrompt = '' } = settingsIn(useObservable(ctx.config.values(AGENT_CONFIG)))
  const choose = (slot: ModelSlot) => (model: (typeof models.defaults)[ModelSlot]) =>
    void editModels(ctx, ({ defaults }) => ({ defaults: { ...defaults, [slot]: model } }))

  return (
    <>
      <ProvidersSection ctx={ctx} />
      <Card title={t('agent.settings.defaults.title')}>
        <SettingRow label={t('agent.settings.defaults.chat')} description={t('agent.settings.defaults.chatDescription')}>
          <ModelSelect ctx={ctx} label={t('agent.settings.defaults.chat')} value={chat && refOf(chat)} onChange={choose('chat')} />
        </SettingRow>
        <SettingRow label={t('agent.settings.defaults.chatTitle')} description={t('agent.settings.defaults.chatTitleDescription')}>
          <ModelSelect
            ctx={ctx}
            label={t('agent.settings.defaults.chatTitle')}
            value={models.defaults.title}
            none={t('agent.settings.defaults.follow')}
            onChange={choose('title')}
          />
        </SettingRow>
        <TitleSettings ctx={ctx} />
        <SettingRow label={t('agent.settings.defaults.timeout')} description={t('agent.settings.defaults.timeoutDescription')}>
          <Timeout
            key={models.timeoutSeconds}
            label={t('agent.settings.defaults.timeout')}
            value={models.timeoutSeconds}
            onChange={(timeoutSeconds) => void editModels(ctx, () => ({ timeoutSeconds }))}
          />
        </SettingRow>
        <Prompt
          key={systemPrompt}
          label={t('agent.settings.systemPrompt')}
          description={t('agent.settings.systemPromptDescription')}
          value={systemPrompt}
          onChange={(text) => void updateSettings(ctx, (current) => ({ ...current, systemPrompt: text }))}
        />
      </Card>
    </>
  )
}

const MAX_TIMEOUT = 600

/** A number of seconds, kept when the person leaves the field; what is not one is put back. */
function Timeout({ label, value, onChange }: { label: string; value: number; onChange(value: number): void }) {
  const [draft, setDraft] = useState(String(value))
  const save = () => {
    const seconds = Math.min(MAX_TIMEOUT, Math.round(Number(draft)))
    if (!(seconds >= 1)) return setDraft(String(value))
    setDraft(String(seconds))
    if (seconds !== value) onChange(seconds)
  }
  return (
    <input
      className="topos-input topos-models-number"
      type="number"
      aria-label={label}
      min={1}
      max={MAX_TIMEOUT}
      value={draft}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={save}
      onKeyDown={(event) => event.key === 'Enter' && save()}
    />
  )
}

/** A prompt, kept when the person leaves the field. */
function Prompt({
  label,
  description,
  value,
  onChange,
}: Record<'label' | 'description' | 'value', string> & { onChange(value: string): void }) {
  const [draft, setDraft] = useState(value)
  return (
    <div className="topos-setting topos-agent-settings-prompt">
      <div className="topos-setting-text">
        <div className="topos-setting-label">{label}</div>
        <div className="topos-setting-description">{description}</div>
      </div>
      <textarea
        aria-label={label}
        rows={5}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => draft !== value && onChange(draft)}
      />
    </div>
  )
}
