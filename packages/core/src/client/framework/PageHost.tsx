import { useCallback } from 'react'
import type { Context } from '@topos/cordis'
import { Icon } from '@topos/ui'
import { isToposError, parseAddress, type ParsedAddress } from '../../shared/index.ts'
import { useCtx, useObservable, useT } from '../ui/hooks.ts'
import type { TabState } from '../workspace.ts'
import { titleOf, useDescriptor } from './AddressViews.tsx'
import { EmbedChain } from './Embed.tsx'
import { ViewBoundary } from './ViewBoundary.tsx'
import { openWithKey, VIEWS_CONFIG } from './views.ts'

/**
 * One tab's page: the page view the registry picks for the tab's address,
 * honoring the person's choice of how to open that kind of address, or the
 * framework's placeholder when no view can show it.
 */
export function PageHost({ ctx, tab, active }: { ctx: Context; tab: TabState; active: boolean }) {
  const t = useT(ctx)
  useObservable(ctx.views.definitions)
  const settings = useObservable(ctx.config.values(VIEWS_CONFIG)) as { openWith?: Record<string, string> }
  const onStateChange = useCallback((state: unknown) => ctx.workspace.setViewState(tab.id, state), [ctx, tab.id])
  const reveal = useObservable(ctx.workspace.reveals).get(tab.id)
  const address = tab.path
  let target: ParsedAddress | undefined
  try {
    target = parseAddress(address)
  } catch (error) {
    if (!isToposError(error, 'INVALID_ADDRESS')) throw error
  }
  const view = target && ctx.views.resolve(target, 'page', settings.openWith?.[openWithKey(target)])
  return (
    <div className="topos-view" data-tab={tab.id} data-path={tab.path} data-address={address} data-view={view?.id} hidden={!active}>
      <EmbedChain chain={[address]}>
        {view?.scale === 'page' && target ? (
          <ViewBoundary
            key={view.id}
            fallback={(error) => <p className="topos-view-error">{t('core.view.crashed', { message: error.message })}</p>}
          >
            <view.component
              ctx={view.ctx}
              address={address}
              target={target}
              path={target.scheme === 'path' ? target.path : ''}
              state={ctx.workspace.viewState(tab.id)}
              onStateChange={onStateChange}
              active={active}
              reveal={reveal}
            />
          </ViewBoundary>
        ) : (
          <PlaceholderPage address={address} />
        )}
      </EmbedChain>
    </div>
  )
}

const UNITS = ['B', 'KB', 'MB', 'GB']

/** `4.2 MB`: one decimal from megabytes up, whole numbers below. */
export function formatSize(bytes: number): string {
  let value = bytes
  let unit = 0
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024
    unit++
  }
  return `${unit >= 2 ? value.toFixed(1) : Math.round(value)} ${UNITS[unit]}`
}

/**
 * What a tab shows when no view can open its address. The file is described
 * the way the file tree describes it, so the tab reads as the same thing; a
 * view arriving later (a plugin switched on) replaces the placeholder in place.
 */
export function PlaceholderPage({ address }: { address: string }) {
  const ctx = useCtx()
  const t = useT(ctx)
  const state = useDescriptor(ctx, address)
  const entries = useObservable(ctx.vault.entries)
  const locale = useObservable(ctx.i18n.locale)
  const entry = entries.find((candidate) => candidate.path === address && candidate.kind === 'file')
  const meta = entry && [
    formatSize(entry.size),
    t('core.placeholder.modified', { date: new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(entry.mtime) }),
  ]
  const message =
    state.status === 'missing'
      ? t('core.placeholder.missing')
      : state.status === 'invalid'
        ? t('core.address.invalid')
        : address.startsWith('topos:')
          ? t('core.placeholder.unclaimed')
          : t('core.placeholder.unsupported')
  return (
    <div className="topos-placeholder">
      <Icon icon={state.status === 'ready' ? state.descriptor.icon : 'file'} size={40} />
      <h2 className="topos-placeholder-title">{titleOf(state, address)}</h2>
      {meta && <p className="topos-placeholder-meta">{meta.join(' · ')}</p>}
      <p className="topos-placeholder-message">{message}</p>
    </div>
  )
}
