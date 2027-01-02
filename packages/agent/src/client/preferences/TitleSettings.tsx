import { useState } from 'react'
import type { Context } from '@topos/cordis'
import { SettingRow, useObservable, useT } from '@topos/core/client'
import { Switch } from '@topos/ui'
import { DEFAULT_CHAT_TITLE_PROMPT } from '../../core/conversations/title-prompt.ts'
import { AGENT_CONFIG, settingsIn, updateChatOptions } from '../settings.ts'

/** Whether a model names conversations, and what it is told. */
export function TitleSettings({ ctx }: { ctx: Context }) {
  const t = useT(ctx)
  const { autoTitleEnabled = true, chatTitlePrompt = '' } = settingsIn(useObservable(ctx.config.values(AGENT_CONFIG))).chatOptions
  const standard = DEFAULT_CHAT_TITLE_PROMPT[ctx.i18n.locale.getSnapshot().startsWith('zh') ? 'zh' : 'en']
  return (
    <>
      <SettingRow label={t('agent.settings.autoTitle')} description={t('agent.settings.autoTitleDescription')}>
        <Switch
          label={t('agent.settings.autoTitle')}
          checked={autoTitleEnabled}
          onChange={(value) => void updateChatOptions(ctx, { autoTitleEnabled: value })}
        />
      </SettingRow>
      {autoTitleEnabled && <Prompt key={chatTitlePrompt} ctx={ctx} value={chatTitlePrompt || standard} standard={standard} />}
    </>
  )
}

/** Kept when the person leaves the field; the prompt that comes with Topos is kept as none. */
function Prompt({ ctx, value, standard }: { ctx: Context; value: string; standard: string }) {
  const t = useT(ctx)
  const [draft, setDraft] = useState(value)
  const save = () => {
    const prompt = draft.trim()
    if (prompt !== value) void updateChatOptions(ctx, { chatTitlePrompt: prompt === standard ? '' : prompt })
    if (!prompt) setDraft(standard)
  }
  return (
    <div className="topos-setting topos-agent-settings-prompt">
      <div className="topos-setting-text">
        <div className="topos-setting-label">{t('agent.settings.titlePrompt')}</div>
        <div className="topos-setting-description">{t('agent.settings.titlePromptDescription')}</div>
      </div>
      <textarea
        aria-label={t('agent.settings.titlePrompt')}
        rows={3}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={save}
      />
    </div>
  )
}
