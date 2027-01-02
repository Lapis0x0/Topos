import type { Context } from '@topos/cordis'
import { Ribbon } from '../layout/Ribbon.tsx'
import { PeekEdge, Workbench } from '../layout/Workbench.tsx'
import { readRibbon, RIBBON_CONFIG } from '../ribbon.ts'
import { CordisContext, FrameworkContext, useObservable, useT } from './hooks.ts'
import { DialogHost } from './DialogHost.tsx'
import { ModalPage } from '../layout/ModalPage.tsx'
import { Notices } from './Notices.tsx'
import { VaultFooter } from './VaultFooter.tsx'

export function ConnectionBanner({ ctx }: { ctx: Context }) {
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
  const ribbon = readRibbon(useObservable(ctx.config.values(RIBBON_CONFIG))).shown
  return (
    <FrameworkContext.Provider value={ctx}>
      {/* core's own components outside any view belong to the shell */}
      <CordisContext.Provider value={ctx}>
        <div className="topos-app" data-platform={window.toposDesktop?.platform} data-ribbon={ribbon || undefined}>
          {ribbon && <Ribbon ctx={ctx} />}
          <Workbench ctx={ctx} footer={<VaultFooter ctx={ctx} settings={!ribbon} />} />
          <PeekEdge ctx={ctx} />
          <ConnectionBanner ctx={ctx} />
          <ModalPage ctx={ctx} />
          <Notices ctx={ctx} />
          <DialogHost ctx={ctx} />
        </div>
      </CordisContext.Provider>
    </FrameworkContext.Provider>
  )
}
