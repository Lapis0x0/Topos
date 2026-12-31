import { useEffect, useState } from 'react'
import type { Context } from '@topos/cordis'
import { Icon, IconButton, Logo, Tooltip } from '@topos/ui'
import { useObservable, useT } from './hooks.ts'

/**
 * The foot of the left dock: which vault this is (on the desktop, the way to
 * the others), a mark while the host is not there to save to, and the settings
 * when the ribbon is not there to hold them.
 */
export function VaultFooter({ ctx, settings }: { ctx: Context; settings: boolean }) {
  const t = useT(ctx)
  const online = useObservable(ctx.remote.statusObservable) === 'open'
  const [name, setName] = useState('')
  useEffect(() => {
    let stale = false
    void ctx.remote
      .service('vaultInfo')
      .name()
      .then((value) => {
        if (!stale) setName(value)
      })
    return () => {
      stale = true
    }
  }, [ctx])
  // only the desktop app has other vaults to open
  const switches = useObservable(ctx.actions.list).some((action) => action.id === 'app.openVault')
  const label = (
    <>
      <Logo size={18} />
      <span className="topos-vault-title">{name}</span>
    </>
  )
  const status = t('core.vault.offline')
  return (
    <>
      {switches ? (
        <button
          type="button"
          className="topos-vault-name"
          title={t('core.command.openVault')}
          onClick={() => ctx.actions.run('app.openVault')}
        >
          {label}
        </button>
      ) : (
        <span className="topos-vault-name">{label}</span>
      )}
      {!online && (
        <Tooltip label={status}>
          <span className="topos-vault-status" role="img" tabIndex={0} aria-label={status}>
            <Icon icon="offline" />
          </span>
        </Tooltip>
      )}
      {settings && (
        <IconButton
          className="topos-settings-button"
          icon="settings"
          size="sm"
          label={t('core.command.settings')}
          onClick={() => ctx.actions.run('app.settings')}
        />
      )}
    </>
  )
}
