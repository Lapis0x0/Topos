import { useEffect, useId, useMemo, useRef, useState, type ComponentProps, type KeyboardEvent, type RefObject } from 'react'
import type { Context } from '@topos/cordis'
import { showSettings, useObservable, useT } from '@topos/core/client'
import { Button, Select, SettingCard, SettingRow, useLayer } from '@topos/ui'
import { isEnabled, modelName, readModelsConfig, refOf, type ModelRef, type ModelsConfig } from '../../shared/index.ts'
import { modelsValues } from '../service.ts'
import { MODELS_SECTION } from './section.ts'

/** The settings of the models, and every later change to them. */
export function useModelsConfig(ctx: Context): ModelsConfig {
  const values = useObservable(modelsValues(ctx))
  return useMemo(() => readModelsConfig(values), [values])
}

export interface ModelSelectProps {
  ctx: Context
  label: string
  value: ModelRef | null | undefined
  /** What no choice means, such as following another one. Without it there is always a choice. */
  none?: string
  onChange(model: ModelRef | undefined): void
}

/** One of the models that are switched on, by provider. */
export function ModelSelect({ ctx, label, value, none, onChange }: ModelSelectProps) {
  const t = useT(ctx)
  const { providers, chatModels } = useModelsConfig(ctx)
  const options = providers.flatMap(({ id, name }) =>
    chatModels
      .filter((model) => model.providerId === id && isEnabled(model))
      .map((model) => ({ value: JSON.stringify(refOf(model)), label: modelName(model), group: name })),
  )
  const chosen = value ? JSON.stringify({ provider: value.provider, model: value.model }) : ''
  const known = options.some((option) => option.value === chosen)
  const first = none ?? (known ? undefined : t(options.length ? 'models.select.choose' : 'models.select.empty'))
  return (
    <Select
      label={label}
      value={known ? chosen : ''}
      options={first === undefined ? options : [{ value: '', label: first }, ...options]}
      disabled={options.length === 0}
      onChange={(next) => onChange(next ? (JSON.parse(next) as ModelRef) : undefined)}
    />
  )
}

/** For the head of a page whose settings need a model: where to add the first one, while there is none. */
export function NoModels({ ctx }: { ctx: Context }) {
  const t = useT(ctx)
  const { chatModels } = useModelsConfig(ctx)
  if (chatModels.some(isEnabled)) return null
  return (
    <SettingCard data-tone="notice">
      <SettingRow label={t('models.none.title')} description={t('models.none.description')}>
        <Button size="sm" variant="primary" onClick={() => showSettings(ctx, MODELS_SECTION)}>
          {t('models.none.action')}
        </Button>
      </SettingRow>
    </SettingCard>
  )
}

export interface SearchSelectProps {
  label: string
  value: string
  options: readonly string[]
  placeholder: string
  /** Said when nothing matches. */
  empty: string
  disabled?: boolean
  onChange(value: string): void
}

/** The list under the field, in front of the dialog it is in. */
function OptionList({ field, ...props }: ComponentProps<'div'> & { field: HTMLElement; ref: RefObject<HTMLDivElement | null> }) {
  useLayer(props.ref, field, 'bottom-start', 4)
  return <div {...props} />
}

/** One choice among more than fit a list: what is typed narrows it. */
export function SearchSelect({ label, value, options, placeholder, empty, disabled, onChange }: SearchSelectProps) {
  const id = useId()
  const list = useRef<HTMLDivElement>(null)
  const [field, setField] = useState<HTMLElement | null>(null)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [at, setAt] = useState(-1)
  const found = useMemo(() => options.filter((option) => option.toLowerCase().includes(query.trim().toLowerCase())), [options, query])
  useEffect(() => {
    list.current?.children[at]?.scrollIntoView({ block: 'nearest' })
  }, [at])

  const choose = (option: string) => {
    onChange(option)
    setQuery('')
    setOpen(false)
  }
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      setOpen(true)
      setAt((current) => Math.max(0, Math.min(found.length - 1, current + (event.key === 'ArrowDown' ? 1 : -1))))
    } else if (event.key === 'Enter') {
      // never the form's
      event.preventDefault()
      const option = found[at] ?? (found.length === 1 ? found[0] : undefined)
      if (open && option !== undefined) choose(option)
    } else if (event.key === 'Escape' && open) {
      // only the list closes, not the dialog it is in
      event.preventDefault()
      event.stopPropagation()
      setOpen(false)
    }
  }

  return (
    <div className="topos-models-search-select" onBlur={() => setOpen(false)}>
      <input
        ref={setField}
        className="topos-input"
        role="combobox"
        aria-label={label}
        aria-expanded={open}
        aria-controls={id}
        aria-activedescendant={open && at >= 0 ? `${id}-${at}` : undefined}
        placeholder={placeholder}
        spellCheck={false}
        disabled={disabled}
        value={query}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onChange={(event) => {
          setQuery(event.target.value)
          setAt(-1)
          setOpen(true)
        }}
        onKeyDown={onKeyDown}
      />
      {open && field && (
        // a press on the list must not take the focus from the field, which would close it first
        <OptionList
          ref={list}
          field={field}
          id={id}
          role="listbox"
          aria-label={label}
          className="topos-models-options"
          onMouseDown={(event) => event.preventDefault()}
        >
          {found.map((option, index) => (
            <div
              key={option}
              id={`${id}-${index}`}
              role="option"
              className="topos-models-option"
              aria-selected={option === value}
              data-at={index === at || undefined}
              onClick={() => choose(option)}
              onMouseMove={() => setAt(index)}
            >
              {option}
            </div>
          ))}
          {found.length === 0 && <div className="topos-models-options-empty">{empty}</div>}
        </OptionList>
      )}
    </div>
  )
}
