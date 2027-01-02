import { useEffect, useState, useSyncExternalStore } from 'react'
import type { Context } from '@topos/cordis'
import { useT } from '@topos/core/client'
import { Button, SettingCard, SettingRow, TextField, useDraft } from '@topos/ui'
import { getCliRuntimeDescriptor } from '../core/cli-runtime/registry.ts'
import { AgentsSettings } from './agents/AgentsSettings.tsx'
import type { CliInstallation } from '../shared/remote.ts'
import { NotificationSettings } from './preferences/NotificationSettings.tsx'

/** Topos's own agent, and the CLIs the chat can talk with besides. */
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
      <SettingCard
        title={t('agent.settings.clis')}
        description={t('agent.settings.clisDescription')}
        action={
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
        }
      >
        {installations?.map((installation) => (
          <CliRow key={installation.runtimeId} ctx={ctx} installation={installation} />
        ))}
      </SettingCard>
    </>
  )
}

/** One CLI: where it was found, and the path the person may give instead. */
function CliRow({ ctx, installation: { runtimeId, path, override, overrideMissing } }: { ctx: Context; installation: CliInstallation }) {
  const t = useT(ctx)
  const name = t(`agent.${getCliRuntimeDescriptor(runtimeId).labelKey}`)
  const draft = useDraft(
    override ?? '',
    (chosen) => void ctx.agent.connection.setCliPath(runtimeId, chosen),
    (text) => text.trim(),
  )
  return (
    <SettingRow label={name} description={path ?? t('agent.settings.cliNotFound')}>
      <TextField
        label={t('agent.settings.cliPath', { name })}
        showLabel={false}
        placeholder={t('agent.settings.cliPathPlaceholder')}
        error={overrideMissing ? t('agent.settings.cliPathMissing') : undefined}
        spellCheck={false}
        {...draft}
      />
    </SettingRow>
  )
}
