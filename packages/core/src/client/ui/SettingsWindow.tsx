import { useEffect } from 'react'
import type { Context } from '@topos/cordis'
import { APPEARANCE_CONFIG } from '../appearance.ts'
import { ActionMenuHost } from '../framework/ActionMenu.tsx'
import { PageShell } from '../layout/PageShell.tsx'
import { settingsAt } from '../settings.ts'
import { SETTINGS_QUERY } from '../settings-window.ts'
import { ConnectionBanner } from './App.tsx'
import { DialogHost } from './DialogHost.tsx'
import { CordisContext, FrameworkContext, useObservable, useT } from './hooks.ts'
import { Notices } from './Notices.tsx'

/** How long a section that does not come, of a plugin that is off, is waited for, in milliseconds. */
const PATIENCE = 1000

/** Resolves once the page looks as it will stay: in its language and colours, with the section asked for. */
async function drawn(ctx: Context, signal: AbortSignal): Promise<void> {
  await Promise.all([ctx.config.ready('general'), ctx.config.ready(APPEARANCE_CONFIG)])
  await new Promise<void>((done) => {
    const look = () => {
      const asked = ctx.workspace.modal.getSnapshot()?.address ?? ''
      const body = document.querySelector<HTMLElement>('.topos-settings-body')
      const there = asked.endsWith('/') || !asked.includes('/') || asked.endsWith(`/${body?.dataset.section}`)
      if (there && body?.querySelector('.topos-settings-section > *')) finish()
    }
    const finish = () => {
      observer.disconnect()
      clearTimeout(timer)
      done()
    }
    const observer = new MutationObserver(look)
    observer.observe(document.body, { childList: true, subtree: true, attributeFilter: ['data-section'] })
    const timer = setTimeout(finish, PATIENCE)
    signal.addEventListener('abort', finish)
    look()
  })
}

/** The whole of the desktop app's settings window: the page that is a dialog elsewhere, and what may open over it. */
export function SettingsWindow({ ctx }: { ctx: Context }) {
  const t = useT(ctx)
  const tab = useObservable(ctx.workspace.modal)
  const sections = useObservable(ctx.settings.sections)
  const path = tab?.address.replace(/^topos:settings\/?/, '') ?? ''
  // plugins load one after another: the section asked for may come a moment after the first
  const there = settingsAt(sections, path).shown !== undefined
  useEffect(() => {
    document.title = t('core.settings.title')
  })
  useEffect(() => {
    const url = new URL(location.href)
    url.searchParams.set(SETTINGS_QUERY, path)
    history.replaceState(null, '', url)
  }, [path])
  useEffect(() => {
    const stop = new AbortController()
    void drawn(ctx, stop.signal).then(() => {
      if (!stop.signal.aborted) void window.toposDesktop?.settings?.ready()
    })
    return () => stop.abort()
  }, [ctx])
  return (
    <FrameworkContext.Provider value={ctx}>
      <CordisContext.Provider value={ctx}>
        <div className="topos-settings-window" data-platform={window.toposDesktop?.platform}>
          {window.toposDesktop?.platform === 'darwin' && <header className="topos-settings-bar">{t('core.settings.title')}</header>}
          {tab && there && <PageShell ctx={ctx} tab={tab} area="modal" active />}
          <ActionMenuHost />
          <ConnectionBanner ctx={ctx} />
          <Notices ctx={ctx} />
          <DialogHost ctx={ctx} />
        </div>
      </CordisContext.Provider>
    </FrameworkContext.Provider>
  )
}
