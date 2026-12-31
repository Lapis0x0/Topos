import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { Icon, type IconSource } from './Icon.tsx'
import { Tooltip, type TooltipSide } from './Tooltip.tsx'

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** primary: ink fill, one per surface; secondary: outlined; ghost: text only; danger: destructive confirm. Default secondary. */
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger'
  /** md is the 32 px control height; sm (28 px) is for dense places such as rows and toasts. */
  size?: 'md' | 'sm'
  icon?: IconSource
  children: ReactNode
}

export function Button({ variant = 'secondary', size = 'md', icon, children, className, type = 'button', ...rest }: ButtonProps) {
  return (
    <button {...rest} type={type} className={cx('topos-button', className)} data-variant={variant} data-size={size}>
      {icon && <Icon icon={icon} size={size === 'sm' ? 14 : 16} />}
      {children}
    </button>
  )
}

export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children' | 'aria-label'> {
  icon: IconSource
  /** The accessible name, also shown as the tooltip. */
  label: string
  /** A key combination shown in the tooltip, already formatted (`⌘N`). */
  hint?: string
  /** For toggles: whether it is on. Omit for plain buttons. */
  pressed?: boolean
  /** The side its tooltip shows on. */
  tooltip?: TooltipSide
  size?: 'md' | 'sm'
}

export function IconButton({ icon, label, hint, pressed, tooltip, size = 'md', className, type = 'button', ...rest }: IconButtonProps) {
  return (
    <Tooltip label={label} hint={hint} side={tooltip}>
      <button
        {...rest}
        type={type}
        className={cx('topos-icon-button', className)}
        aria-label={label}
        aria-pressed={pressed}
        data-size={size}
      >
        <Icon icon={icon} />
      </button>
    </Tooltip>
  )
}

export function cx(...names: (string | false | null | undefined)[]): string {
  return names.filter(Boolean).join(' ')
}
