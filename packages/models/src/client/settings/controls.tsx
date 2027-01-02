import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react'
import type { Context } from '@topos/cordis'
import { useObservable, useT } from '@topos/core/client'
import { cx, Icon } from '@topos/ui'
import { isEnabled, modelName, readModelsConfig, refOf, type ModelRef, type ModelsConfig } from '../../shared/index.ts'
import { modelsValues } from '../service.ts'

/** The settings of the models, and every later change to them. */
export function useModelsConfig(ctx: Context): ModelsConfig {
  const values = useObservable(modelsValues(ctx))
  return useMemo(() => readModelsConfig(values), [values])
}

export interface SelectOption {
  value: string
  label: string
}

export interface SelectProps {
  label: string
  value: string
  options?: readonly SelectOption[]
  groups?: readonly { label: string; options: readonly SelectOption[] }[]
  disabled?: boolean
  onChange(value: string): void
}

/** One choice among many. */
export function Select({ label, value, options = [], groups = [], disabled, onChange }: SelectProps) {
  const list = (items: readonly SelectOption[]) =>
    items.map((option) => (
      <option key={option.value} value={option.value}>
        {option.label}
      </option>
    ))
  return (
    <span className="topos-models-select">
      <select aria-label={label} value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)}>
        {list(options)}
        {groups.map((group) => (
          <optgroup key={group.label} label={group.label}>
            {list(group.options)}
          </optgroup>
        ))}
      </select>
      <Icon icon="chevronDown" size={14} />
    </span>
  )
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
  const groups = providers.flatMap(({ id, name }) => {
    const options = chatModels
      .filter((model) => model.providerId === id && isEnabled(model))
      .map((model) => ({ value: JSON.stringify(refOf(model)), label: modelName(model) }))
    return options.length ? [{ label: name, options }] : []
  })
  const chosen = value ? JSON.stringify({ provider: value.provider, model: value.model }) : ''
  const known = groups.some(({ options }) => options.some((option) => option.value === chosen))
  const first = none ?? (known ? undefined : t(groups.length ? 'models.select.choose' : 'models.select.empty'))
  return (
    <Select
      label={label}
      value={known ? chosen : ''}
      options={first === undefined ? [] : [{ value: '', label: first }]}
      groups={groups}
      disabled={groups.length === 0}
      onChange={(next) => onChange(next ? (JSON.parse(next) as ModelRef) : undefined)}
    />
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

/**
 * Show the list in `ref` under the field before it, in the browser's top
 * layer: nothing clips it there, and no dialog is above it.
 */
function useListLayer(ref: RefObject<HTMLElement | null>, open: boolean) {
  useLayoutEffect(() => {
    const list = ref.current
    if (!open || !list) return
    const place = () => {
      const { left, bottom, width } = list.previousElementSibling!.getBoundingClientRect()
      list.style.left = `${left}px`
      list.style.top = `${bottom + 4}px`
      list.style.width = `${width}px`
      list.style.maxHeight = `${Math.max(80, Math.min(240, window.innerHeight - bottom - 12))}px`
    }
    list.popover = 'manual'
    list.showPopover()
    place()
    window.addEventListener('scroll', place, true)
    window.addEventListener('resize', place)
    return () => {
      window.removeEventListener('scroll', place, true)
      window.removeEventListener('resize', place)
    }
  }, [ref, open])
}

/** One choice among more than fit a list: what is typed narrows it. */
export function SearchSelect({ label, value, options, placeholder, empty, disabled, onChange }: SearchSelectProps) {
  const id = useId()
  const list = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  useListLayer(list, open)
  const [query, setQuery] = useState('')
  const [at, setAt] = useState(-1)
  const found = useMemo(() => options.filter((option) => option.toLowerCase().includes(query.trim().toLowerCase())), [options, query])
  useEffect(() => list.current?.children[at]?.scrollIntoView({ block: 'nearest' }), [at])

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
      {open && (
        // a press on the list must not take the focus from the field, which would close it first
        <div
          ref={list}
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
        </div>
      )}
    </div>
  )
}

/** A setting whose control takes the whole width, under its name. */
export function Block({
  label,
  aside,
  children,
  className,
}: {
  label: string
  aside?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <div className={cx('topos-models-block', className)}>
      <div className="topos-models-block-head">
        <span className="topos-setting-label">{label}</span>
        {aside}
      </div>
      {children}
    </div>
  )
}

/** A card of settings that belong together. */
export function Card({
  title,
  description,
  action,
  children,
}: {
  title: string
  description?: string
  action?: ReactNode
  children: ReactNode
}) {
  return (
    <section className="topos-models-card">
      <div className="topos-models-card-head">
        <div>
          <h3 className="topos-models-card-title">{title}</h3>
          {description && <div className="topos-setting-description">{description}</div>}
        </div>
        {action}
      </div>
      {children}
    </section>
  )
}

/** What went wrong, at the foot of a form. */
export const Problem = ({ children }: { children: ReactNode }) =>
  children ? (
    <p role="alert" className="topos-models-problem">
      {children}
    </p>
  ) : null
