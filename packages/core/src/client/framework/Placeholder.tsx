import { Icon } from '@topos/ui'
import { useFramework, useObservable, useT } from '../ui/hooks.ts'
import { titleOf, useDescriptor } from './AddressViews.tsx'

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
  const ctx = useFramework()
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
