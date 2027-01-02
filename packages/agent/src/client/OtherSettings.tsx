import type { Context } from '@topos/cordis'
import { useObservable, useT } from '@topos/core/client'
import { Button, SegmentedControl, SettingCard, SettingRow, Switch } from '@topos/ui'
import { SNIPPETS_PATH, openSnippetsFile } from '../core/snippets/snippets.ts'
import { ExportSettings, ScaleSetting } from './preferences/ChatViewSettings.tsx'
import { AGENT_CONFIG, settingsIn, updateChatOptions } from './settings.ts'

/** How the chat takes and shows messages. */
export function OtherSettings({ ctx }: { ctx: Context }) {
  const t = useT(ctx)
  const { chatOptions } = settingsIn(useObservable(ctx.config.values(AGENT_CONFIG)))
  return (
    <>
      <SettingCard title={t('agent.settings.interaction')}>
        <SettingRow label={t('agent.settings.enterNewline')} description={t('agent.settings.enterNewlineDescription')}>
          <Switch
            label={t('agent.settings.enterNewline')}
            checked={chatOptions.enterKeyCreatesNewline ?? false}
            onChange={(enterKeyCreatesNewline) => void updateChatOptions(ctx, { enterKeyCreatesNewline })}
          />
        </SettingRow>
        <SettingRow label={t('agent.settings.mentions')} description={t('agent.settings.mentionsDescription')}>
          <SegmentedControl
            label={t('agent.settings.mentions')}
            value={chatOptions.mentionDisplayMode ?? 'inline'}
            options={[
              { value: 'inline', label: t('agent.settings.mentions.inline') },
              { value: 'badge', label: t('agent.settings.mentions.badge') },
            ]}
            onChange={(mentionDisplayMode) => void updateChatOptions(ctx, { mentionDisplayMode })}
          />
        </SettingRow>
        <SettingRow label={t('agent.settings.responseInfo')} description={t('agent.settings.responseInfoDescription')}>
          <Switch
            label={t('agent.settings.responseInfo')}
            checked={chatOptions.showResponseInfo ?? false}
            onChange={(showResponseInfo) => void updateChatOptions(ctx, { showResponseInfo })}
          />
        </SettingRow>
        <ScaleSetting ctx={ctx} />
      </SettingCard>
      <ExportSettings ctx={ctx} />
      <SettingCard>
        <SettingRow label={t('agent.settings.snippets')} description={t('agent.settings.snippetsDescription', { path: SNIPPETS_PATH })}>
          <Button size="sm" onClick={() => void openSnippetsFile(ctx.agent.createApp())}>
            {t('agent.settings.snippetsOpen')}
          </Button>
        </SettingRow>
      </SettingCard>
    </>
  )
}
