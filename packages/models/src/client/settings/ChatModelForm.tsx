import { useId, useState } from 'react'
import type { Context } from '@topos/cordis'
import { SettingRow, useT } from '@topos/core/client'
import { Button, Dialog, Icon, IconButton, SegmentedControl, Switch } from '@topos/ui'
import {
  isModel,
  PARAMETER_TYPES,
  refOf,
  THINKING_STYLES,
  type ChatModel,
  type CustomParameter,
  type ModelInput,
  type ModelProvider,
  type ThinkingStyle,
} from '../../shared/index.ts'
import { chatModelReplaced, editModels } from '../edits.ts'
import { Problem, SearchSelect, Select, useModelsConfig } from './controls.tsx'
import { useAvailable, useKnown } from './useAvailable.ts'

interface FormProps {
  ctx: Context
  provider: ModelProvider
  onClose(): void
}

const INPUTS: readonly ModelInput[] = ['text', 'image']

/** Whether the text of a parameter is a value of its type. */
function isValid({ type, value }: CustomParameter): boolean {
  if (type === 'number') return value.trim() !== '' && Number.isFinite(Number(value))
  if (type === 'boolean') return value === 'true' || value === 'false'
  if (type === 'text') return true
  try {
    JSON.parse(value)
    return true
  } catch {
    return false
  }
}

/** Add a chat model to a provider, one with all its settings or many at once; or change `model`. */
export function ChatModelForm({ ctx, provider, model: edited, onClose }: FormProps & { model?: ChatModel }) {
  const t = useT(ctx)
  const form = useId()
  const [mode, setMode] = useState<'single' | 'batch'>('single')
  const available = useAvailable(ctx, provider.id, 'chat')
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set())
  const [problem, setProblem] = useState('')
  const batch = mode === 'batch'

  const write = (edit: Parameters<typeof editModels>[1]) =>
    void editModels(ctx, edit).then(onClose, (error: unknown) => setProblem((error as Error).message))

  return (
    <Dialog
      title={t(edited ? 'models.chat.edit' : 'models.chat.add')}
      width="wide"
      actions={
        <>
          <Button onClick={onClose}>{t('models.cancel')}</Button>
          {batch ? (
            <Button
              variant="primary"
              disabled={chosen.size === 0}
              onClick={() =>
                write(({ chatModels }) => ({
                  chatModels: [...chatModels, ...[...chosen].map((model) => ({ providerId: provider.id, model }))],
                }))
              }
            >
              {t('models.batch.add', { count: chosen.size })}
            </Button>
          ) : (
            <Button variant="primary" type="submit" form={form}>
              {t(edited ? 'models.save' : 'models.add')}
            </Button>
          )}
        </>
      }
      onClose={onClose}
    >
      {!edited && (
        <div className="topos-models-mode">
          <SegmentedControl<'single' | 'batch'>
            label={t('models.batch.mode')}
            value={mode}
            options={[
              { value: 'single', label: t('models.batch.single') },
              { value: 'batch', label: t('models.batch.batch') },
            ]}
            onChange={setMode}
          />
        </div>
      )}
      {batch ? (
        <Batch ctx={ctx} provider={provider} available={available} chosen={chosen} onChoose={setChosen} />
      ) : (
        <Single
          ctx={ctx}
          id={form}
          provider={provider}
          model={edited}
          available={available}
          onProblem={setProblem}
          onSubmit={(model) =>
            write(edited ? chatModelReplaced(refOf(edited), model) : ({ chatModels }) => ({ chatModels: [...chatModels, model] }))
          }
        />
      )}
      <Problem>{problem}</Problem>
    </Dialog>
  )
}

interface SingleProps {
  ctx: Context
  id: string
  provider: ModelProvider
  model?: ChatModel
  available: ReturnType<typeof useAvailable>
  onProblem(problem: string): void
  onSubmit(model: ChatModel): void
}

/** One model and its settings. What the person leaves alone stays unset, and goes by what is known of the model. */
function Single({ ctx, id, provider, model: edited, available, onProblem, onSubmit }: SingleProps) {
  const t = useT(ctx)
  const { chatModels } = useModelsConfig(ctx)
  const [draft, setDraft] = useState<ChatModel>(edited ?? { providerId: provider.id, model: '' })
  const [parameters, setParameters] = useState<readonly CustomParameter[]>(edited?.parameters ?? [])
  const known = useKnown(ctx, provider.id, draft.model)
  const change = (part: Partial<ChatModel>) => setDraft((current) => ({ ...current, ...part }))
  const changeParameter = (index: number, parameter?: CustomParameter) =>
    setParameters((current) => current.toSpliced(index, 1, ...(parameter ? [parameter] : [])))
  const input = draft.input ?? known.input ?? ['text']
  const inUse = [draft.temperature, draft.topP, draft.maxTokens].filter((value) => value !== undefined).length + parameters.length

  const submit = () => {
    const model = draft.model.trim()
    if (!model) return onProblem(t('models.chat.idMissing'))
    const ref = { provider: provider.id, model }
    if (chatModels.some((other) => isModel(ref)(other) && !(edited && isModel(refOf(edited))(other))))
      return onProblem(t('models.chat.idTaken', { model }))
    const own = parameters.map((parameter) => ({ ...parameter, key: parameter.key.trim() })).filter(({ key }) => key)
    const wrong = own.find((parameter) => !isValid(parameter))
    if (wrong) return onProblem(t('models.chat.parameterWrong', { name: wrong.key }))
    const name = draft.name?.trim()
    onSubmit({
      ...draft,
      model,
      name: name && name !== model ? name : undefined,
      parameters: own.length ? own : undefined,
    })
  }

  return (
    <form
      id={id}
      className="topos-models-form"
      autoComplete="off"
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        submit()
      }}
    >
      <Available ctx={ctx} available={available} value={draft.model} onChange={(model) => change({ model, name: undefined })} />
      <SettingRow label={t('models.chat.id')} description={t('models.chat.idDescription')}>
        <input
          className="topos-input"
          aria-label={t('models.chat.id')}
          required
          placeholder="gpt-5-mini"
          spellCheck={false}
          value={draft.model}
          onChange={(event) => change({ model: event.target.value })}
        />
      </SettingRow>
      <SettingRow label={t('models.chat.name')}>
        <input
          className="topos-input"
          aria-label={t('models.chat.name')}
          placeholder={draft.model || t('models.chat.namePlaceholder')}
          value={draft.name ?? ''}
          onChange={(event) => change({ name: event.target.value })}
        />
      </SettingRow>
      <SettingRow label={t('models.chat.thinking')} description={t('models.chat.thinkingDescription')}>
        <Select
          label={t('models.chat.thinking')}
          value={draft.thinking ?? 'auto'}
          options={THINKING_STYLES.map((value) => ({ value, label: t(`models.chat.thinking.${value}`) }))}
          onChange={(value) => change({ thinking: value === 'auto' ? undefined : (value as ThinkingStyle) })}
        />
      </SettingRow>
      <SettingRow label={t('models.chat.input')} description={t('models.chat.inputDescription')}>
        <div className="topos-models-chips">
          {INPUTS.map((kind) => {
            const on = input.includes(kind)
            return (
              <button
                key={kind}
                type="button"
                className="topos-models-chip"
                aria-pressed={on}
                // one of them has to stay
                onClick={() =>
                  (!on || input.length > 1) && change({ input: INPUTS.filter((other) => input.includes(other) !== (other === kind)) })
                }
              >
                {t(`models.chat.input.${kind}`)}
              </button>
            )
          })}
        </div>
      </SettingRow>
      <SettingRow label={t('models.chat.context')} description={t('models.chat.contextDescription')}>
        <input
          className="topos-input topos-models-number"
          type="number"
          min={1}
          aria-label={t('models.chat.context')}
          placeholder={known.contextWindow ? String(known.contextWindow) : t('models.chat.contextUnknown')}
          value={draft.contextWindow ?? ''}
          onChange={(event) => change({ contextWindow: Number(event.target.value) || undefined })}
        />
      </SettingRow>
      <details className="topos-models-parameters">
        <summary>
          <Icon icon="chevronRight" size={14} />
          <span className="topos-setting-label">{t('models.parameters.title')}</span>
          <span className="topos-setting-description">
            {inUse ? t('models.parameters.inUse', { count: inUse }) : t('models.parameters.description')}
          </span>
        </summary>
        <Parameter
          label={t('models.parameters.temperature')}
          value={draft.temperature}
          initial={0.8}
          max={2}
          step={0.01}
          onChange={(temperature) => change({ temperature })}
        />
        <Parameter
          label={t('models.parameters.topP')}
          value={draft.topP}
          initial={0.9}
          max={1}
          step={0.01}
          onChange={(topP) => change({ topP })}
        />
        <Parameter
          label={t('models.parameters.maxTokens')}
          value={draft.maxTokens}
          initial={4096}
          min={256}
          max={65536}
          step={256}
          whole
          onChange={(maxTokens) => change({ maxTokens })}
        />
        <SettingRow label={t('models.parameters.custom')} description={t('models.parameters.customDescription')}>
          <Button size="sm" onClick={() => setParameters((current) => [...current, { key: '', value: '', type: 'text' }])}>
            {t('models.parameters.customAdd')}
          </Button>
        </SettingRow>
        {parameters.map((parameter, index) => (
          <div key={index} className="topos-models-pair">
            <input
              className="topos-input"
              aria-label={t('models.parameters.key')}
              placeholder={t('models.parameters.key')}
              spellCheck={false}
              value={parameter.key}
              onChange={(event) => changeParameter(index, { ...parameter, key: event.target.value })}
            />
            <Select
              label={t('models.parameters.type')}
              value={parameter.type}
              options={PARAMETER_TYPES.map((value) => ({ value, label: t(`models.parameters.type.${value}`) }))}
              onChange={(type) => changeParameter(index, { ...parameter, type: type as CustomParameter['type'] })}
            />
            <input
              className="topos-input"
              aria-label={t('models.parameters.value')}
              placeholder={t('models.parameters.value')}
              spellCheck={false}
              value={parameter.value}
              onChange={(event) => changeParameter(index, { ...parameter, value: event.target.value })}
            />
            <IconButton icon="trash" size="sm" label={t('models.remove')} onClick={() => changeParameter(index)} />
          </div>
        ))}
      </details>
    </form>
  )
}

/** The models a provider says it has, to take the name of one from. */
export function Available({
  ctx,
  available: { models, error, loading },
  value,
  disabled,
  onChange,
}: {
  ctx: Context
  available: ReturnType<typeof useAvailable>
  value: string
  disabled?: boolean
  onChange(model: string): void
}) {
  const t = useT(ctx)
  return (
    <SettingRow
      label={t('models.available')}
      description={loading ? t('models.loading') : error && t('models.availableFailed', { reason: error })}
    >
      <SearchSelect
        label={t('models.available')}
        value={value}
        options={models}
        placeholder={t('models.searchModels')}
        empty={t('models.noMatch')}
        disabled={disabled || loading || models.length === 0}
        onChange={onChange}
      />
    </SettingRow>
  )
}

/** A number sent with every request once it is switched on. */
function Parameter({
  label,
  value,
  initial,
  min = 0,
  max,
  step,
  whole,
  onChange,
}: {
  label: string
  value: number | undefined
  initial: number
  min?: number
  /** Where the slider ends; a larger `whole` number can be typed. */
  max: number
  step: number
  whole?: boolean
  onChange(value: number | undefined): void
}) {
  // what it was set to, for when it is switched on again
  const [last, setLast] = useState(value ?? initial)
  const set = (text: string) => {
    const number = Number(text)
    if (!text || !Number.isFinite(number)) return
    const next = whole ? Math.max(1, Math.round(number)) : Math.min(max, Math.max(min, number))
    setLast(next)
    onChange(next)
  }
  return (
    <>
      <SettingRow label={label}>
        {value !== undefined && (
          <>
            <input
              type="range"
              aria-label={label}
              min={min}
              max={max}
              step={step}
              value={value}
              onChange={(event) => set(event.target.value)}
            />
            <input
              className="topos-input topos-models-number"
              type="number"
              aria-label={label}
              min={whole ? 1 : min}
              max={whole ? undefined : max}
              step={whole ? 1 : step}
              value={value}
              onChange={(event) => set(event.target.value)}
            />
          </>
        )}
        <Switch label={label} checked={value !== undefined} onChange={(on) => onChange(on ? last : undefined)} />
      </SettingRow>
    </>
  )
}

/** Many models at once, each with nothing set. */
function Batch({
  ctx,
  provider,
  available: { models, error, loading },
  chosen,
  onChoose,
}: {
  ctx: Context
  provider: ModelProvider
  available: ReturnType<typeof useAvailable>
  chosen: ReadonlySet<string>
  onChoose(chosen: ReadonlySet<string>): void
}) {
  const t = useT(ctx)
  const { chatModels } = useModelsConfig(ctx)
  const [query, setQuery] = useState('')
  const added = new Set(chatModels.filter(({ providerId }) => providerId === provider.id).map(({ model }) => model))
  const found = models.filter((model) => model.toLowerCase().includes(query.trim().toLowerCase()))
  const free = found.filter((model) => !added.has(model))
  const all = free.length > 0 && free.every((model) => chosen.has(model))
  const addedCount = models.filter((model) => added.has(model)).length

  return (
    <div className="topos-models-batch">
      <input
        className="topos-input"
        aria-label={t('models.searchModels')}
        placeholder={t('models.searchModels')}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      <div className="topos-models-batch-list">
        <div className="topos-models-batch-head">
          <label>
            <input
              type="checkbox"
              checked={all}
              disabled={free.length === 0}
              onChange={() => onChoose(all ? new Set([...chosen].filter((model) => !free.includes(model))) : new Set([...chosen, ...free]))}
            />
            {t('models.batch.all')}
          </label>
          <span className="topos-models-count">
            {addedCount > 0 && `${t('models.added')} ${addedCount} · `}
            {t('models.batch.chosen')} {chosen.size} / {models.length}
          </span>
        </div>
        <div className="topos-models-batch-rows">
          {loading ? (
            <p className="topos-models-empty">{t('models.loading')}</p>
          ) : found.length === 0 ? (
            <p className="topos-models-empty">
              {error && !models.length ? t('models.availableFailed', { reason: error }) : t('models.noMatch')}
            </p>
          ) : (
            found.map((model) => (
              <label key={model} className="topos-models-batch-row" data-added={added.has(model) || undefined}>
                <input
                  type="checkbox"
                  checked={chosen.has(model)}
                  disabled={added.has(model)}
                  onChange={() => {
                    const next = new Set(chosen)
                    if (!next.delete(model)) next.add(model)
                    onChoose(next)
                  }}
                />
                <span className="topos-models-mono">{model}</span>
                {added.has(model) && <span className="topos-models-badge">{t('models.added')}</span>}
              </label>
            ))
          )}
        </div>
      </div>
      <p className="topos-setting-description">{t('models.batch.hint')}</p>
    </div>
  )
}
