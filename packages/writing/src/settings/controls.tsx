import { useState, type ReactNode } from 'react'
import { SettingRow } from '@topos/core/client'
import { Icon, TextField } from '@topos/ui'

/** One of a few, in a list that opens. */
export function Select<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: T
  options: readonly { value: T; label: string }[]
  onChange(value: T): void
}) {
  return (
    <span className="topos-writing-select">
      <select aria-label={label} value={value} onChange={(event) => onChange(event.target.value as T)}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <Icon icon="chevronDown" size={14} />
    </span>
  )
}

/** A whole number, taken when the person leaves the field; what is not one goes back to what it was. */
export function NumberRow({
  label,
  description,
  value,
  min,
  max = Infinity,
  onChange,
}: {
  label: string
  description?: string
  value: number
  min: number
  max?: number
  onChange(value: number): void
}) {
  return (
    <TextRow
      label={label}
      description={description}
      value={String(value)}
      inputMode="numeric"
      parse={(text) => (/^\s*\d+\s*$/.test(text) ? String(Math.min(max, Math.max(min, Number(text)))) : null)}
      onChange={(text) => onChange(Number(text))}
    />
  )
}

/** A short text, taken when the person leaves the field. `parse` gives what it becomes, or null to go back. */
export function TextRow({
  label,
  description,
  value,
  inputMode,
  parse = (text) => text,
  onChange,
}: {
  label: string
  description?: string
  value: string
  inputMode?: 'numeric'
  parse?(text: string): string | null
  onChange(value: string): void
}) {
  return (
    <SettingRow label={label} description={description}>
      <Draft key={value} value={value} parse={parse} onChange={onChange}>
        {(draft) => (
          <TextField
            className="topos-writing-short-field"
            label={label}
            showLabel={false}
            inputMode={inputMode}
            value={draft.text}
            onChange={draft.set}
            onBlur={draft.save}
            onKeyDown={(event) => event.key === 'Enter' && draft.save()}
          />
        )}
      </Draft>
    </SettingRow>
  )
}

/** A longer text, under its name. */
export function LongTextRow({
  label,
  description,
  value,
  onChange,
}: {
  label: string
  description?: string
  value: string
  onChange(value: string): void
}) {
  return (
    <div className="topos-setting topos-writing-long">
      <div className="topos-setting-text">
        <div className="topos-setting-label">{label}</div>
        {description && <div className="topos-setting-description">{description}</div>}
      </div>
      <Draft key={value} value={value} parse={(text) => text} onChange={onChange}>
        {(draft) => (
          <textarea
            className="topos-input"
            aria-label={label}
            rows={3}
            value={draft.text}
            onChange={(event) => draft.set(event.target.value)}
            onBlur={draft.save}
          />
        )}
      </Draft>
    </div>
  )
}

interface DraftState {
  text: string
  set(text: string): void
  save(): void
}

/** What is being typed, apart from what is saved. */
export function Draft({
  value,
  parse,
  onChange,
  children,
}: {
  value: string
  parse(text: string): string | null
  onChange(value: string): void
  children(draft: DraftState): ReactNode
}) {
  const [text, set] = useState(value)
  const save = () => {
    const next = parse(text)
    set(next ?? value)
    if (next !== null && next !== value) onChange(next)
  }
  return children({ text, set, save })
}
