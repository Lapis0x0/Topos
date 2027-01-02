import { cx } from './Button.tsx'
import { Icon, type IconSource } from './Icon.tsx'

/** Points at what is folded, and turns down when it opens. */
export function Chevron({ open, size = 14, className }: { open: boolean; size?: number; className?: string }) {
  return (
    <span className={cx('topos-chevron', className)} data-open={open || undefined}>
      <Icon icon="chevronRight" size={size} />
    </span>
  )
}

const RING: IconSource = { path: 'M21 12a9 9 0 1 1-6.2-8.56' }

/** Something is being waited for. */
export function Spinner({ size = 12 }: { size?: number }) {
  return (
    <span className="topos-spinner">
      <Icon icon={RING} size={size} />
    </span>
  )
}
