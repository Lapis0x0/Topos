import type { Context } from '@topos/cordis'
import { NumberField, SettingCard, SettingRow, TextArea, useDraft } from '@topos/ui'
import { useObservable, useT } from '@topos/core/client'
import { editModels, modelFor, ModelSelect, refOf, useModelsConfig, type ModelSlot } from '@topos/models/client'
import { ProvidersSection } from '@topos/models/client/settings'
import { TitleSettings } from './preferences/TitleSettings.tsx'
import { AGENT_CONFIG, settingsIn, updateSettings } from './settings.ts'

const MAX_TIMEOUT = 600

/** The models everything about AI takes its answers from, and what every conversation begins with. */
export function ModelSettings({ ctx }: { ctx: Context }) {
  const t = useT(ctx)
  const models = useModelsConfig(ctx)
  const chat = modelFor(models, 'chat')
  const { systemPrompt = '' } = settingsIn(useObservable(ctx.config.values(AGENT_CONFIG)))
  const prompt = useDraft(systemPrompt, (text) => void updateSettings(ctx, (current) => ({ ...current, systemPrompt: text })))
  const choose = (slot: ModelSlot) => (model: (typeof models.defaults)[ModelSlot]) =>
    void editModels(ctx, ({ defaults }) => ({ defaults: { ...defaults, [slot]: model } }))

  return (
    <>
      <ProvidersSection ctx={ctx} />
      <SettingCard title={t('agent.settings.defaults.title')}>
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
          <NumberField
            label={t('agent.settings.defaults.timeout')}
            value={models.timeoutSeconds}
            min={1}
            max={MAX_TIMEOUT}
            unit={t('agent.settings.defaults.seconds')}
            onChange={(timeoutSeconds) => void editModels(ctx, () => ({ timeoutSeconds }))}
          />
        </SettingRow>
        <SettingRow stacked label={t('agent.settings.systemPrompt')} description={t('agent.settings.systemPromptDescription')}>
          <TextArea label={t('agent.settings.systemPrompt')} rows={5} {...prompt} />
        </SettingRow>
      </SettingCard>
    </>
  )
}
