import { useEffect, useState, useSyncExternalStore } from 'react'
import type { Context } from '@topos/cordis'
import { SettingRow, useT } from '@topos/core/client'
import { Button, TextField } from '@topos/ui'
import { getCliRuntimeDescriptor } from '../core/cli-runtime/registry.ts'
import { AgentsSettings } from './agents/AgentsSettings.tsx'
import type { CliInstallation } from '../shared/remote.ts'
import { NotificationSettings } from './preferences/NotificationSettings.tsx'

/** The CLIs the chat can talk with. */
export function AgentSettings({ ctx }: { ctx: Context }) {
  const t = useT(ctx)
  const { connection } = ctx.agent
  useEffect(() => connection.start(), [connection])
  const installations = useSyncExternalStore(connection.installations.subscribe, connection.installations.getSnapshot)
  const [looking, setLooking] = useState(false)

  return (
    <>
      <AgentsSettings ctx={ctx} />
      <NotificationSettings ctx={ctx} />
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
      </div>
    </>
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
