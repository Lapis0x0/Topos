import { Button, Icon } from '@topos/ui'
import { useFramework, useObservable, useT } from '../ui/hooks.ts'
import { titleOf, useDescriptor } from './AddressViews.tsx'
import { usePluginAbsence } from './PluginAbsent.tsx'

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
 * When a plugin that is off could, the tab offers to switch it on.
 */
export function PlaceholderPage({ address }: { address: string }) {
  const ctx = useFramework()
  const t = useT(ctx)
  const state = useDescriptor(ctx, address)
  useObservable(ctx.vault.entries)
  const locale = useObservable(ctx.i18n.locale)
  const found = ctx.vault.entry(address)
  const entry = found?.kind === 'file' ? found : undefined
  const meta = entry && [
    formatSize(entry.size),
    t('core.placeholder.modified', { date: new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(entry.mtime) }),
  ]
  const owner = state.status === 'missing' || state.status === 'invalid' ? undefined : ctx.plugins.ownerOf(address)
  const absence = usePluginAbsence(ctx, owner)
  // its plugin is on its way: a moment of nothing, rather than a word nobody can read in time
  if (owner && !absence) return null
  const message =
    absence?.message ??
    (state.status === 'missing'
      ? t('core.placeholder.missing')
      : state.status === 'invalid'
        ? t('core.address.invalid')
        : address.startsWith('topos:')
          ? t('core.placeholder.unclaimed')
          : t('core.placeholder.unsupported'))
  return (
    <div className="topos-placeholder">
      <Icon icon={state.status === 'ready' ? state.descriptor.icon : 'file'} size={40} />
      <h2 className="topos-placeholder-title">{titleOf(state, address)}</h2>
      {meta && <p className="topos-placeholder-meta">{meta.join(' · ')}</p>}
      <p className="topos-placeholder-message">{message}</p>
      {absence && (
        <Button size="sm" variant="primary" onClick={absence.action.run}>
          {absence.action.label}
        </Button>
      )}
    </div>
  )
}
