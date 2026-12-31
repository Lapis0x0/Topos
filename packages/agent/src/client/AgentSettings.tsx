import { useEffect, useState, useSyncExternalStore } from 'react'
import type { Context } from '@topos/cordis'
import { SettingRow, useObservable, useT } from '@topos/core/client'
import { Button, SegmentedControl, Switch, TextField } from '@topos/ui'
import { getCliRuntimeDescriptor } from '../core/cli-runtime/registry.ts'
import { SNIPPETS_PATH, openSnippetsFile } from '../core/snippets/snippets.ts'
import { DEFAULT_SETTINGS, type ChatOptions } from '../settings/settings.ts'
import type { CliInstallation } from '../shared/remote.ts'
import { AGENT_CONFIG, updateSettings } from './settings.ts'

/** The chat's settings: the CLIs it can talk with, and how it writes and shows messages. */
export function AgentSettings({ ctx }: { ctx: Context }) {
  const t = useT(ctx)
  const { connection } = ctx.agent
  useEffect(() => connection.start(), [connection])
  const installations = useSyncExternalStore(connection.installations.subscribe, connection.installations.getSnapshot)
  const [looking, setLooking] = useState(false)
  const { chatOptions = DEFAULT_SETTINGS.chatOptions, systemPrompt = '' } = useObservable(ctx.config.values(AGENT_CONFIG)) as Partial<
    typeof DEFAULT_SETTINGS
  >
  const setOptions = (options: Partial<ChatOptions>) =>
    void updateSettings(ctx, (current) => ({ ...current, chatOptions: { ...current.chatOptions, ...options } }))

  return (
    <div className="topos-agent-settings">
      <SettingRow label={t('agent.settings.clis')} description={t('agent.settings.clisDescription')}>
        <Button
          size="sm"
          disabled={looking}
          onClick={() => {
            setLooking(true)
            void connection.lookForClis().finally(() => setLooking(false))
          }}
        >
          {t('agent.settings.lookAgain')}
        </Button>
      </SettingRow>
      {installations?.map((installation) => (
        <CliRow key={installation.runtimeId} ctx={ctx} installation={installation} />
      ))}
      <SettingRow label={t('agent.settings.enterNewline')} description={t('agent.settings.enterNewlineDescription')}>
        <Switch
          label={t('agent.settings.enterNewline')}
          checked={chatOptions.enterKeyCreatesNewline ?? false}
          onChange={(enterKeyCreatesNewline) => setOptions({ enterKeyCreatesNewline })}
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
          onChange={(mentionDisplayMode) => setOptions({ mentionDisplayMode })}
        />
      </SettingRow>
      <SettingRow label={t('agent.settings.responseInfo')} description={t('agent.settings.responseInfoDescription')}>
        <Switch
          label={t('agent.settings.responseInfo')}
          checked={chatOptions.showResponseInfo ?? false}
          onChange={(showResponseInfo) => setOptions({ showResponseInfo })}
        />
      </SettingRow>
      <SettingRow label={t('agent.settings.snippets')} description={t('agent.settings.snippetsDescription', { path: SNIPPETS_PATH })}>
        <Button size="sm" onClick={() => void openSnippetsFile(ctx.agent.createApp())}>
          {t('agent.settings.snippetsOpen')}
        </Button>
      </SettingRow>
      <SystemPrompt
        key={systemPrompt}
        label={t('agent.settings.systemPrompt')}
        description={t('agent.settings.systemPromptDescription')}
        value={systemPrompt}
        onChange={(text) => void updateSettings(ctx, (current) => ({ ...current, systemPrompt: text }))}
      />
    </div>
  )
}

/** One CLI: where it was found, and the path the person may give instead. */
function CliRow({ ctx, installation: { runtimeId, path, override, overrideMissing } }: { ctx: Context; installation: CliInstallation }) {
  const t = useT(ctx)
  const [draft, setDraft] = useState(override ?? '')
  const name = t(`agent.${getCliRuntimeDescriptor(runtimeId).labelKey}`)
  const save = () => {
    if (draft.trim() !== (override ?? '')) void ctx.agent.connection.setCliPath(runtimeId, draft)
  }
  return (
    <SettingRow label={name} description={path ?? t('agent.settings.cliNotFound')}>
      <TextField
        className="topos-agent-settings-path"
        label={t('agent.settings.cliPath', { name })}
        showLabel={false}
        placeholder={t('agent.settings.cliPathPlaceholder')}
        value={draft}
        error={overrideMissing ? t('agent.settings.cliPathMissing') : undefined}
        spellCheck={false}
        onChange={setDraft}
        onBlur={save}
        onKeyDown={(event) => event.key === 'Enter' && save()}
      />
    </SettingRow>
  )
}

function SystemPrompt({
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
