import { Component, useCallback, type ErrorInfo, type ReactNode } from 'react'
import type { Context } from '@topos/cordis'
import { basename } from '../../shared/index.ts'
import type { TabState } from '../workspace.ts'
import { CordisContext, useObservable, useT } from './hooks.ts'
import { DialogHost } from './DialogHost.tsx'

/** Keeps one view's crash inside its own pane. */
class ViewBoundary extends Component<{ fallback: (error: Error) => ReactNode; children: ReactNode }, { error: Error | null }> {
  override state = { error: null as Error | null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(error, info.componentStack)
  }

  override render() {
    return this.state.error ? this.props.fallback(this.state.error) : this.props.children
  }
}

function ViewHost({ ctx, tab, active }: { ctx: Context; tab: TabState; active: boolean }) {
  const t = useT(ctx)
  useObservable(ctx.views.definitions)
  const definition = ctx.views.resolve(tab.path, tab.mode)
  const onStateChange = useCallback((state: unknown) => ctx.workspace.setViewState(tab.id, state), [ctx, tab.id])
  const reveal = useObservable(ctx.workspace.reveals).get(tab.id)
  const View = definition?.component
  return (
    <div className="topos-view" data-tab={tab.id} data-path={tab.path} data-view={definition?.id} hidden={!active}>
      {View ? (
        <ViewBoundary
          key={definition.id}
          fallback={(error) => <p className="topos-view-error">{t('core.view.crashed', { message: error.message })}</p>}
        >
          <View
            ctx={definition.ctx}
            path={tab.path}
            state={ctx.workspace.viewState(tab.id)}
            onStateChange={onStateChange}
            active={active}
            reveal={reveal}
          />
        </ViewBoundary>
      ) : (
        <p className="topos-view-error">{t('core.view.none')}</p>
      )}
    </div>
  )
}

function TabBar({ ctx }: { ctx: Context }) {
  const t = useT(ctx)
  const layout = useObservable(ctx.workspace.layout)
  if (layout.tabs.length === 0) return null
  return (
    <div className="topos-tabbar" role="tablist">
      {layout.tabs.map((tab) => {
        const name = basename(tab.path)
        const title = name.toLowerCase().endsWith('.md') ? name.slice(0, -3) : name
        const selected = tab.id === layout.active
        return (
          <div key={tab.id} className="topos-tab" data-active={selected} data-path={tab.path}>
            <button
              type="button"
              role="tab"
              aria-selected={selected}
              className="topos-tab-title"
              title={tab.path}
              onClick={() => ctx.workspace.activate(tab.id)}
            >
              {title}
            </button>
            <button
              type="button"
              className="topos-tab-close"
              aria-label={t('core.tabs.close', { name: title })}
              onClick={() => ctx.workspace.close(tab.id)}
            >
              ×
            </button>
          </div>
        )
      })}
    </div>
  )
}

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
  const panels = useObservable(ctx.sidebar.panels)
  const shown = useObservable(ctx.sidebar.active) ?? panels[0]?.id
  const layout = useObservable(ctx.workspace.layout)
  return (
    <CordisContext.Provider value={ctx}>
      <div className="topos-app">
        <aside className="topos-sidebar">
          <div className="topos-sidebar-footer">
            <button
              type="button"
              className="topos-icon-button"
              aria-label={t('core.command.settings')}
              onClick={() => ctx.commands.execute('app.settings')}
            >
              ⚙
            </button>
          </div>
          <div className="topos-sidebar-tabs" role="tablist">
            {panels.map((panel) => (
              <button
                key={panel.id}
                type="button"
                role="tab"
                className="topos-sidebar-tab"
                data-panel={panel.id}
                aria-selected={panel.id === shown}
                onClick={() => ctx.sidebar.show(panel.id)}
              >
                {panel.title()}
              </button>
            ))}
          </div>
          {panels.map((panel) => (
            <section key={panel.id} className="topos-panel" role="tabpanel" data-panel={panel.id} hidden={panel.id !== shown}>
              <panel.component ctx={panel.ctx} />
            </section>
          ))}
        </aside>
        <main className="topos-main">
          <TabBar ctx={ctx} />
          <div className="topos-views">
            {layout.tabs.map((tab) => (
              <ViewHost key={tab.id} ctx={ctx} tab={tab} active={tab.id === layout.active} />
            ))}
            {layout.tabs.length === 0 && (
              <div className="topos-empty">
                <p>{t('core.empty.title')}</p>
              </div>
            )}
          </div>
        </main>
        <ConnectionBanner ctx={ctx} />
        <DialogHost ctx={ctx} />
      </div>
    </CordisContext.Provider>
  )
}
