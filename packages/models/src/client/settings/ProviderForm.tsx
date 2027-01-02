import { useEffect, useId, useState, type FormEvent } from 'react'
import type { Context } from '@topos/cordis'
import { useT } from '@topos/core/client'
import { Button, Dialog, FormError, IconButton, Select, SettingRow, Switch } from '@topos/ui'
import {
  CUSTOM_PRESET,
  originOf,
  presetOf,
  PRESETS,
  requestUrl,
  type ApiType,
  type ModelProvider,
  type ProviderPreset,
  type SecretsInfo,
} from '../../shared/index.ts'
import { editModels } from '../edits.ts'
import { useModelsConfig } from './controls.tsx'

/** Names of the protocols, the same in every language. */
export const API_LABELS: Record<ApiType, string> = {
  'openai-compatible': 'OpenAI Compatible',
  'openai-responses': 'OpenAI Responses',
  anthropic: 'Anthropic',
  gemini: 'Gemini',
}

interface Header {
  name: string
  /** Left out while it is the one the host has, which is never shown. */
  value?: string
}

/** The name suggested for a provider: the preset's, counted on when it is taken. */
function freeName(name: string, taken: readonly string[]): string {
  let free = name
  for (let count = 2; taken.includes(free); count++) free = `${name} ${count}`
  return free
}

/** Add a provider made from `preset`, or change `provider`. Of a key the host already has, it only says that there is one. */
export function ProviderForm({
  ctx,
  preset: picked = CUSTOM_PRESET,
  provider,
  onClose,
}: {
  ctx: Context
  preset?: ProviderPreset
  provider?: ModelProvider
  onClose(saved?: ModelProvider): void
}) {
  const t = useT(ctx)
  const form = useId()
  const api = ctx.remote.service('models')
  const { providers } = useModelsConfig(ctx)
  const taken = providers.filter(({ id }) => id !== provider?.id).map(({ name }) => name)
  const nameOf = ({ id, name }: ProviderPreset) => freeName(id === CUSTOM_PRESET.id ? t('models.picker.custom') : name, taken)

  const [draft, setDraft] = useState<ModelProvider>(
    () =>
      provider ?? {
        // never shown and never changed: the host keeps the key under it
        id: `${picked.id}-${crypto.randomUUID().slice(0, 8)}`,
        name: nameOf(picked),
        preset: picked.id,
        api: picked.apis[0]!,
        baseUrl: picked.baseUrl,
      },
  )
  const [key, setKey] = useState<string>()
  const [kept, setKept] = useState<SecretsInfo>({ key: false, headers: [] })
  const [headers, setHeaders] = useState<Header[]>([])
  const [problem, setProblem] = useState('')
  const [saving, setSaving] = useState(false)
  const change = (part: Partial<ModelProvider>) => setDraft((current) => ({ ...current, ...part }))
  const changeHeader = (index: number, header?: Header) => setHeaders((current) => current.toSpliced(index, 1, ...(header ? [header] : [])))

  useEffect(() => {
    if (!provider) return
    void api.secrets(provider.id).then(
      (info) => {
        setKept(info)
        setHeaders(info.headers.map((name) => ({ name })))
      },
      (error: unknown) => setProblem((error as Error).message),
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps -- what is kept is read once, when the form opens
  }, [])

  const preset = presetOf(draft.preset)
  // what the host keeps was given for one host, and is not sent to another
  const moved = !!provider && originOf(draft.baseUrl) !== originOf(provider.baseUrl)
  const hasKey = kept.key && key === undefined && !moved

  const save = async () => {
    const next = { ...draft, name: draft.name.trim(), baseUrl: draft.baseUrl.trim() }
    if (!next.name) return setProblem(t('models.form.nameMissing'))
    if (taken.includes(next.name)) return setProblem(t('models.form.nameTaken', { name: next.name }))
    if (!originOf(next.baseUrl)) return setProblem(t('models.form.addressWrong'))
    const known = (header: Header) => !moved && kept.headers.includes(header.name)
    if (headers.some((header) => header.name.trim() && header.value === undefined && !known(header)))
      return setProblem(t('models.form.headerValueMissing'))
    setSaving(true)
    try {
      await api.setSecrets(next.id, { baseUrl: next.baseUrl, key, headers })
      await editModels(ctx, (config) => ({
        providers: provider ? config.providers.map((other) => (other.id === next.id ? next : other)) : [...config.providers, next],
      }))
      onClose(next)
    } catch (error) {
      setProblem((error as Error).message)
      setSaving(false)
    }
  }

  return (
    <Dialog
      title={t(provider ? 'models.providers.edit' : 'models.providers.add')}
      width="wide"
      actions={
        <>
          <Button onClick={() => onClose()}>{t('models.cancel')}</Button>
          <Button variant="primary" type="submit" form={form} disabled={saving}>
            {t(provider ? 'models.save' : 'models.add')}
          </Button>
        </>
      }
      onClose={() => onClose()}
    >
      <form
        id={form}
        className="topos-models-form"
        autoComplete="off"
        // what is missing is said in the form, in the person's language
        noValidate
        onSubmit={(event: FormEvent) => {
          event.preventDefault()
          void save()
        }}
      >
        <SettingRow label={t('models.form.name')} description={t('models.form.nameDescription')}>
          <input
            className="topos-input"
            aria-label={t('models.form.name')}
            required
            value={draft.name}
            onChange={(event) => change({ name: event.target.value })}
          />
        </SettingRow>
        <SettingRow label={t('models.form.preset')}>
          <Select
            label={t('models.form.preset')}
            value={preset.id}
            options={[CUSTOM_PRESET, ...PRESETS].map(({ id, name }) => ({ value: id, label: name }))}
            onChange={(id) => {
              const next = presetOf(id)
              change({
                preset: id,
                api: next.apis[0]!,
                baseUrl: next.baseUrl,
                // the name goes along for as long as it is the suggested one
                ...(!provider && draft.name === nameOf(preset) && { name: nameOf(next) }),
              })
            }}
          />
        </SettingRow>
        <SettingRow label={t('models.form.api')}>
          <Select
            label={t('models.form.api')}
            value={draft.api}
            options={preset.apis.map((value) => ({ value, label: API_LABELS[value] }))}
            onChange={(value) => change({ api: value as ApiType })}
          />
        </SettingRow>
        <SettingRow
          stacked
          label={t('models.form.key')}
          aside={
            preset.keyUrl && (
              <a href={preset.keyUrl} target="_blank" rel="noopener noreferrer">
                {t('models.form.getKey')}
              </a>
            )
          }
        >
          <div className="topos-models-key">
            <input
              className="topos-input"
              type="password"
              // not one of the person's accounts: browsers offer to fill and keep those
              autoComplete="new-password"
              aria-label={t('models.form.key')}
              placeholder={t(hasKey ? 'models.form.keyKept' : 'models.form.keyPlaceholder')}
              value={key ?? ''}
              onChange={(event) => setKey(event.target.value || (kept.key ? undefined : ''))}
            />
            {hasKey && (
              <Button variant="ghost" onClick={() => setKey('')}>
                {t('models.form.forgetKey')}
              </Button>
            )}
          </div>
          <span className="topos-field-note" data-tone={moved && kept.key && !key ? 'danger' : undefined}>
            {moved && kept.key && !key
              ? t('models.form.keyMoved')
              : kept.key && key === ''
                ? t('models.form.keyForgotten')
                : t('models.form.keyDescription')}
          </span>
        </SettingRow>
        <SettingRow stacked label={t('models.form.address')}>
          <input
            className="topos-input"
            aria-label={t('models.form.address')}
            required
            inputMode="url"
            spellCheck={false}
            placeholder={preset.example ?? (preset.baseUrl || CUSTOM_PRESET.example)}
            value={draft.baseUrl}
            onChange={(event) => change({ baseUrl: event.target.value })}
          />
          <span className="topos-field-note">
            {t('models.form.preview')} <span className="topos-mono">{requestUrl(draft)}</span>
          </span>
        </SettingRow>
        {draft.api === 'anthropic' && (
          <SettingRow label={t('models.form.caching')} description={t('models.form.cachingDescription')}>
            <Switch
              label={t('models.form.caching')}
              checked={draft.promptCaching !== false}
              onChange={(on) => change({ promptCaching: on ? undefined : false })}
            />
          </SettingRow>
        )}
        <SettingRow label={t('models.form.headers')} description={t('models.form.headersDescription')}>
          <Button size="sm" onClick={() => setHeaders((current) => [...current, { name: '', value: '' }])}>
            {t('models.form.headersAdd')}
          </Button>
        </SettingRow>
        {headers.map((header, index) => (
          <div key={index} className="topos-pair">
            <input
              className="topos-input"
              aria-label={t('models.form.headerName')}
              placeholder={t('models.form.headerName')}
              value={header.name}
              // the host has the value under this name
              readOnly={header.value === undefined}
              onChange={(event) => changeHeader(index, { ...header, name: event.target.value })}
            />
            <input
              className="topos-input"
              type="password"
              autoComplete="new-password"
              aria-label={t('models.form.headerValue')}
              placeholder={t(header.value === undefined ? 'models.form.headerKept' : 'models.form.headerValue')}
              value={header.value ?? ''}
              onChange={(event) => changeHeader(index, { ...header, value: event.target.value })}
            />
            <IconButton icon="trash" size="sm" label={t('models.remove')} onClick={() => changeHeader(index)} />
          </div>
        ))}
        <FormError>{problem}</FormError>
      </form>
    </Dialog>
  )
}
