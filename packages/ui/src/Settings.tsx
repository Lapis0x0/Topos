import {
  useId,
  useState,
  type ButtonHTMLAttributes,
  type ComponentProps,
  type HTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
} from 'react'
import { cx } from './Button.tsx'
import { TextField } from './Field.tsx'
import { Icon, type IconSource } from './Icon.tsx'

/** Settings that belong together: a name and what they are for if the page does not say, then a panel with a row for each. */
export function SettingCard({
  title,
  description,
  action,
  children,
  ...rest
}: {
  title?: string
  description?: string
  /** At the right of the title. */
  action?: ReactNode
  children?: ReactNode
} & Omit<HTMLAttributes<HTMLElement>, 'title'>) {
  return (
    <section data-setting={title} {...rest} className={cx('topos-setting-card', rest.className)}>
      {(title || description || action) && (
        <div className="topos-setting-card-head">
          <div className="topos-setting-text">
            {title && <h3 className="topos-setting-card-title">{title}</h3>}
            {description && <div className="topos-setting-description">{description}</div>}
          </div>
          {action}
        </div>
      )}
      <div className="topos-setting-panel">{children}</div>
    </section>
  )
}

/** One setting: its name and explanation on the left, its control on the right, or below when it needs the whole width. */
export function SettingRow({
  label,
  name = label,
  icon,
  description,
  aside,
  stacked,
  children,
}: {
  label: string
  /** What the search of the settings knows it by, where the label says more, such as a version. */
  name?: string
  /** Before the name, in a list of things that each have one. */
  icon?: IconSource
  description?: string
  /** At the right of the name of a stacked setting. */
  aside?: ReactNode
  stacked?: boolean
  children?: ReactNode
}) {
  return (
    <div className="topos-setting" data-setting={name} data-stacked={stacked || undefined}>
      {icon && <Icon icon={icon} size={20} />}
      <div className="topos-setting-text">
        <div className="topos-setting-label">{label}</div>
        {description && <div className="topos-setting-description">{description}</div>}
      </div>
      {aside}
      <div className="topos-setting-control">{children}</div>
    </div>
  )
}

export interface SelectOption<T extends string = string> {
  value: T
  label: string
  /** Options of one group stand together under its name. */
  group?: string
}

/** One choice among more than fit side by side. */
export function Select<T extends string>({
  label,
  value,
  options,
  disabled,
  onChange,
}: {
  label: string
  value: T
  options: readonly SelectOption<T>[]
  disabled?: boolean
  onChange(value: T): void
}) {
  const groups = [...new Set(options.map(({ group }) => group))]
  const list = (group: string | undefined) =>
    options
      .filter((option) => option.group === group)
      .map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))
  return (
    <span className="topos-select">
      <select aria-label={label} value={value} disabled={disabled} onChange={(event) => onChange(event.target.value as T)}>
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
      <Icon icon="chevronDown" size={14} />
    </span>
  )
}

/**
 * What is being typed, apart from what is saved: the props of a field that is
 * taken when the person leaves it. `parse` gives what the text becomes, or
 * null to go back to what it was.
 */
export function useDraft(value: string, onChange: (value: string) => void, parse: (text: string) => string | null = (text) => text) {
  const [draft, setDraft] = useState<string | null>(null)
  return {
    value: draft ?? value,
    onChange: setDraft,
    onBlur: () => {
      const next = draft === null ? null : parse(draft)
      setDraft(null)
      if (next !== null && next !== value) onChange(next)
    },
    onKeyDown: ({ key, currentTarget }: KeyboardEvent<HTMLElement>) => {
      if (key === 'Enter' && currentTarget instanceof HTMLInputElement) currentTarget.blur()
    },
  }
}

/** A number, taken when the person leaves the field and brought within its limits. */
export function NumberField({
  label,
  value,
  min,
  max = Infinity,
  decimal,
  unit,
  onChange,
}: {
  label: string
  value: number
  min: number
  max?: number
  /** Whether it may have a fraction. */
  decimal?: boolean
  unit?: string
  onChange(value: number): void
}) {
  const draft = useDraft(
    String(value),
    (text) => onChange(Number(text)),
    (text) => {
      const number = decimal ? Number(text) : Math.round(Number(text))
      return text.trim() && Number.isFinite(number) ? String(Math.min(max, Math.max(min, number))) : null
    },
  )
  return (
    <span className="topos-number">
      <TextField label={label} showLabel={false} inputMode={decimal ? 'decimal' : 'numeric'} {...draft} />
      {unit}
    </span>
  )
}

export interface TextAreaProps extends Omit<ComponentProps<'textarea'>, 'onChange' | 'value'> {
  label: string
  value: string
  onChange(value: string): void
  /** For code. */
  mono?: boolean
}

/** A field of several lines. Its visible name is the caller's. */
export function TextArea({ label, mono, onChange, className, ...rest }: TextAreaProps) {
  return (
    <textarea
      spellCheck={!mono}
      {...rest}
      aria-label={label}
      className={cx('topos-input', 'topos-textarea', mono && 'topos-mono', className)}
      onChange={(event) => onChange(event.target.value)}
    />
  )
}

/** A control under its name, in a form. */
export function Field({ label, description, children }: { label: string; description?: string; children: ReactNode }) {
  const id = useId()
  return (
    <div className="topos-field" role="group" aria-labelledby={id}>
      <span id={id} className="topos-field-label">
        {label}
      </span>
      {children}
      {description && <span className="topos-field-note">{description}</span>}
    </div>
  )
}

/** What is wrong, at the foot of a form. */
export const FormError = ({ children }: { children?: ReactNode }) =>
  children ? (
    <p role="alert" className="topos-form-error">
      {children}
    </p>
  ) : null

export interface ListRowProps extends Omit<HTMLAttributes<HTMLLIElement>, 'title'> {
  ref?: Ref<HTMLLIElement>
  title: ReactNode
  description?: string
  /** What is to be said about it now, such as its state. */
  note?: ReactNode
  tone?: 'danger'
  /** Before the name: a grip, an icon, a choice. */
  leading?: ReactNode
}

/** A line of a `topos-list`: a name, what it is, and at the right what can be done with it. */
export function ListRow({ title, description, note, tone, leading, children, className, ...rest }: ListRowProps) {
  return (
    <li {...rest} className={cx('topos-list-row', className)}>
      {leading}
      <div className="topos-list-row-text">
        <div className="topos-list-row-title">{title}</div>
        {description && (
          <div className="topos-list-row-description" title={description}>
            {description}
          </div>
        )}
        {note && (
          <div className="topos-list-row-note" data-tone={tone}>
            {note}
          </div>
        )}
      </div>
      <div className="topos-list-row-actions">{children}</div>
    </li>
  )
}

/** The last tile of a `topos-tiles` grid: adds one more. */
export function NewTile({ label, ...rest }: { label: string } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" {...rest} className="topos-tile topos-tile-new">
      <Icon icon="plus" size={20} />
      {label}
    </button>
  )
}
