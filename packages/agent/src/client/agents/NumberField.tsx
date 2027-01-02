import { useState } from 'react'
import { TextField } from '@topos/ui'

/** A number kept when the person leaves the field, within its limits. */
export function NumberField({
  label,
  value,
  min,
  max,
  unit,
  onChange,
}: {
  label: string
  value: number
  min: number
  max: number
  unit?: string
  onChange(value: number): void
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const save = () => {
    const number = Math.round(Number(draft))
    if (draft?.trim() && Number.isFinite(number)) onChange(Math.min(max, Math.max(min, number)))
    setDraft(null)
  }
  return (
    <span className="topos-agents-number">
      <TextField
        label={label}
        showLabel={false}
        inputMode="numeric"
        value={draft ?? String(value)}
        onChange={setDraft}
        onBlur={() => draft !== null && save()}
        onKeyDown={(event) => event.key === 'Enter' && draft !== null && save()}
      />
      {unit}
    </span>
  )
}
