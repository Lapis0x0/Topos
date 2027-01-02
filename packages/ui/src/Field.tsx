import { useId, useRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type KeyboardEvent, type ReactNode } from 'react'
import { cx, IconButton } from './Button.tsx'
import { Glider } from './Glider.tsx'
import { Icon } from './Icon.tsx'

export interface TextFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value'> {
  label: string
  /** Show the label above the field; otherwise it is only the accessible name. Default true. */
  showLabel?: boolean
  value: string
  onChange(value: string): void
  /** A line under the field explaining it. */
  description?: string
  /** What is wrong with the value; marks the field invalid. */
  error?: string
}

export function TextField({ label, showLabel = true, value, onChange, description, error, className, ...rest }: TextFieldProps) {
  const id = useId()
  const noteId = description || error ? `${id}-note` : undefined
  return (
    <div className={cx('topos-field', className)}>
      <label htmlFor={id} className="topos-field-label" hidden={!showLabel}>
        {label}
      </label>
      <input
        {...rest}
        id={id}
        className="topos-input"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={noteId}
      />
      {(error || description) && (
        <span id={noteId} className="topos-field-note" data-tone={error ? 'danger' : undefined}>
          {error ?? description}
        </span>
      )}
    </div>
  )
}

export interface SearchFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value' | 'type'> {
  label: string
  /** The name of the button that empties it. */
  clearLabel: string
  value: string
  onChange(value: string): void
}

/** A field that filters what is shown beside it as it is typed in. */
export function SearchField({ label, clearLabel, value, onChange, className, ...rest }: SearchFieldProps) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <div className={cx('topos-search-input', className)}>
      <Icon icon="search" size={15} />
      <input
        {...rest}
        ref={input}
        className="topos-input"
        aria-label={label}
        spellCheck={false}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
      {value && (
        <IconButton
          icon="close"
          size="sm"
          label={clearLabel}
          onClick={() => {
            onChange('')
            input.current!.focus()
          }}
        />
      )}
    </div>
  )
}

export interface SwitchProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onChange' | 'children' | 'role'> {
  /** The accessible name; the visible label is the caller's. */
  label: string
  checked: boolean
  onChange(checked: boolean): void
  disabled?: boolean
}

export function Switch({ label, checked, onChange, disabled, className, ...rest }: SwitchProps) {
  return (
    <button
      {...rest}
      type="button"
      role="switch"
      className={cx('topos-switch', className)}
      aria-label={label}
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
    >
      <span className="topos-switch-thumb" />
    </button>
  )
}

export interface SegmentedOption<T extends string> {
  value: T
  label: string
}

export interface SegmentedControlProps<T extends string> {
  label: string
  options: readonly SegmentedOption<T>[]
  value: T
  onChange(value: T): void
}

/** One choice among a few, all visible. Arrow keys move the choice, as in any radio group. */
export function SegmentedControl<T extends string>({ label, options, value, onChange }: SegmentedControlProps<T>) {
  const move = (event: KeyboardEvent, index: number) => {
    const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0
    if (!step) return
    event.preventDefault()
    const next = options[(index + step + options.length) % options.length]
    onChange(next.value)
    const group = event.currentTarget.parentElement
    ;(group?.querySelector(`[data-value="${CSS.escape(next.value)}"]`) as HTMLElement | null)?.focus()
  }
  return (
    <div role="radiogroup" aria-label={label} className="topos-segmented">
      <Glider watch={[value, ...options.map(({ value, label }) => `${value}=${label}`)].join('\n')} />
      {options.map((option, index) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          className="topos-segmented-option"
          data-value={option.value}
          aria-checked={option.value === value}
          tabIndex={option.value === value ? 0 : -1}
          onClick={() => onChange(option.value)}
          onKeyDown={(event) => move(event, index)}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

/** A key combination, already formatted for the platform (`⌘O`). */
export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="topos-kbd">{children}</kbd>
}
