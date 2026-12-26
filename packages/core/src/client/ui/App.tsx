import type { Context } from '@topos/cordis'
import { IconButton } from '@topos/ui'
import { Workbench } from '../layout/Workbench.tsx'
import { CordisContext, FrameworkContext, useObservable, useT } from './hooks.ts'
import { DialogHost } from './DialogHost.tsx'
import { ModalPage } from '../layout/ModalPage.tsx'
import { Notices } from './Notices.tsx'

function ConnectionBanner({ ctx }: { ctx: Context }) {
  const t = useT(ctx)
  const status = useObservable(ctx.remote.statusObservable)
  if (status === 'open' || status === 'closed') return null
  return (
    <div className="topos-connection" role="status" data-status={status}>
      {status === 'unauthorized' ? t('core.connection.unauthorized') : t('core.connection.connecting')}
    </div>
  )
}

export function App({ ctx }: { ctx: Context }) {
  const t = useT(ctx)
  const settings = (
    <IconButton
      className="topos-settings-button"
      icon="settings"
      size="sm"
      label={t('core.command.settings')}
      onClick={() => ctx.actions.run('app.settings')}
    />
  )
  return (
    <FrameworkContext.Provider value={ctx}>
      {/* core's own components outside any view belong to the shell */}
      <CordisContext.Provider value={ctx}>
        <div className="topos-app" data-platform={window.toposDesktop?.platform}>
          <Workbench ctx={ctx} footer={settings} />
          <ConnectionBanner ctx={ctx} />
          <ModalPage ctx={ctx} />
          <Notices ctx={ctx} />
          <DialogHost ctx={ctx} />
        </div>
      </CordisContext.Provider>
    </FrameworkContext.Provider>
  )
}
