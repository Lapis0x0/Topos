import type { HTMLAttributes } from 'react'
import { cx } from './Button.tsx'
import { Icon, type IconSource } from './Icon.tsx'
import type { RowDecoration } from './Row.tsx'

export interface RefProps extends Omit<HTMLAttributes<HTMLSpanElement>, 'title'> {
  title: string
  /** Shown before the title for kinds of things other than notes. */
  icon?: IconSource
  /** Points at something that does not exist yet. */
  unresolved?: boolean
  decorations?: readonly RowDecoration[]
}

/**
 * A reference inside running text, the smallest of the four sizes an address
 * is shown in. It follows the surrounding type size; the link is an underline,
 * not a color.
 */
export function Ref({ title, icon, unresolved, decorations, className, ...rest }: RefProps) {
  return (
    <span {...rest} className={cx('topos-ref', className)} data-unresolved={unresolved || undefined}>
      {icon && <Icon icon={icon} size={13} />}
      <span className="topos-ref-title">{title}</span>
      {decorations?.map((decoration) => (
        <span key={decoration.id} className="topos-badge" data-tone={decoration.tone}>
          {decoration.label}
        </span>
      ))}
    </span>
  )
}
