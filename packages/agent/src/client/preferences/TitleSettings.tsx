import type { Context } from '@topos/cordis'
import { useObservable, useT } from '@topos/core/client'
import { SettingRow, Switch, TextArea, useDraft } from '@topos/ui'
import { DEFAULT_CHAT_TITLE_PROMPT } from '../../core/conversations/title-prompt.ts'
import { AGENT_CONFIG, settingsIn, updateChatOptions } from '../settings.ts'

/** Whether a model names conversations, and what it is told. */
export function TitleSettings({ ctx }: { ctx: Context }) {
  const t = useT(ctx)
  const { autoTitleEnabled = true, chatTitlePrompt = '' } = settingsIn(useObservable(ctx.config.values(AGENT_CONFIG))).chatOptions
  const standard = DEFAULT_CHAT_TITLE_PROMPT[ctx.i18n.locale.getSnapshot().startsWith('zh') ? 'zh' : 'en']
  // the prompt that comes with Topos is kept as none, so that it follows the language
  const prompt = useDraft(
    chatTitlePrompt || standard,
    (text) => void updateChatOptions(ctx, { chatTitlePrompt: text === standard ? '' : text }),
    (text) => text.trim() || standard,
  )
  return (
    <>
      <SettingRow label={t('agent.settings.autoTitle')} description={t('agent.settings.autoTitleDescription')}>
        <Switch
          label={t('agent.settings.autoTitle')}
          checked={autoTitleEnabled}
          onChange={(value) => void updateChatOptions(ctx, { autoTitleEnabled: value })}
        />
      </SettingRow>
      {autoTitleEnabled && (
        <SettingRow stacked label={t('agent.settings.titlePrompt')} description={t('agent.settings.titlePromptDescription')}>
          <TextArea label={t('agent.settings.titlePrompt')} rows={3} {...prompt} />
        </SettingRow>
      )}
    </>
  )
}
