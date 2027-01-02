import { useId, type ReactNode } from 'react'
import { cx } from '@topos/ui'

export interface SelectOption {
  value: string
  label: string
  group?: string
}

/** One choice out of many, as the system shows such lists. */
export function Select({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: string
  options: readonly SelectOption[]
  onChange(value: string): void
}) {
  const groups = [...new Set(options.map(({ group }) => group))]
  const list = (group: string | undefined) =>
    options
      .filter((option) => option.group === group)
      .map(({ value, label }) => (
        <option key={value} value={value}>
          {label}
        </option>
      ))
  return (
    <select className="topos-input topos-agents-select" aria-label={label} value={value} onChange={(event) => onChange(event.target.value)}>
      {groups.map((group) =>
        group === undefined ? (
          list(group)
        ) : (
          <optgroup key={group} label={group}>
            {list(group)}
          </optgroup>
        ),
      )}
    </select>
  )
}

/** A field of several lines, with its name and explanation above it. */
export function TextArea({
  label,
  description,
  value,
  rows = 6,
  mono,
  error,
  placeholder,
  onChange,
  actions,
}: {
  label: string
  description?: string
  value: string
  rows?: number
  /** For code. */
  mono?: boolean
  error?: string
  placeholder?: string
  onChange(value: string): void
  actions?: ReactNode
}) {
  const id = useId()
  return (
    <div className="topos-agents-textarea">
      <div className="topos-agents-textarea-head">
        <div className="topos-setting-text">
          <label className="topos-setting-label" htmlFor={id}>
            {label}
          </label>
          {description && <div className="topos-setting-description">{description}</div>}
        </div>
        {actions}
      </div>
      <textarea
        id={id}
        className={cx('topos-input', mono && 'topos-agents-mono')}
        rows={rows}
        value={value}
        placeholder={placeholder}
        spellCheck={!mono}
        aria-invalid={error ? true : undefined}
        onChange={(event) => onChange(event.target.value)}
      />
      {error && (
        <span className="topos-field-note" data-tone="danger">
          {error}
        </span>
      )}
    </div>
  )
}

/** A line of a list: a name, what it is, and what can be done with it. */
export function ListRow({
  title,
  description,
  note,
  tone,
  leading,
  children,
}: {
  title: ReactNode
  description?: string
  note?: ReactNode
  tone?: 'danger'
  leading?: ReactNode
  children: ReactNode
}) {
  return (
    <li className="topos-agents-row">
      {leading}
      <div className="topos-agents-row-text">
        <div className="topos-agents-row-title">{title}</div>
        {description && (
          <div className="topos-agents-row-description" title={description}>
            {description}
          </div>
        )}
        {note && (
          <div className="topos-agents-row-note" data-tone={tone}>
            {note}
          </div>
        )}
      </div>
      <div className="topos-agents-row-actions">{children}</div>
    </li>
  )
}
