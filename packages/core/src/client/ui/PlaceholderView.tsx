import type { ViewProps } from '../registries.ts'
import { useT } from './hooks.ts'

/** Shown for files no plugin has a view for. The file is left untouched. */
export function PlaceholderView({ ctx, path }: ViewProps) {
  const t = useT(ctx)
  return (
    <div className="topos-placeholder">
      <p className="topos-placeholder-name">{path}</p>
      <p>{t('core.placeholder.unsupported')}</p>
    </div>
  )
}
