import { useEffect, useState } from 'react'
import type { Context } from '@topos/cordis'
import { SettingRow, useT } from '@topos/core/client'
import { Button, Dialog, IconButton, Menu, Switch, TextField } from '@topos/ui'
import {
  activeProvider,
  newWebSearchProvider,
  WEB_SEARCH_PROVIDER_TYPES,
  type WebSearchProvider,
  type WebSearchProviderType,
  type WebSearchSettings,
  ZHIPU_ENGINES,
  ZHIPU_RECENCIES,
} from '../../core/web-search/types.ts'
import { NumberField } from './NumberField.tsx'
import { ListRow, Select, TextArea } from './parts.tsx'
import { attempt, failure } from './state.ts'

/** Where the web is searched, and how much of it the model gets. */
export function WebSearchDialog({ ctx, onClose }: { ctx: Context; onClose(): void }) {
  const t = useT(ctx)
  const { api } = ctx.agent.connection
  const [settings, setSettings] = useState<WebSearchSettings | null>(null)
  const [editing, setEditing] = useState<WebSearchProvider | null>(null)
  useEffect(() => void attempt(ctx, api.webSearch().then(setSettings)), [ctx, api])
  const [menu, setMenu] = useState<Element | null>(null)
  const save = (next: WebSearchSettings) => attempt(ctx, api.saveWebSearch(next).then(setSettings))
  const typeName = (type: WebSearchProviderType) => (type === 'bing' ? t('agent.webSearch.bing') : newWebSearchProvider(type, '').name)

  return (
    <Dialog
      width="wide"
      title={t('agent.webSearch.title')}
      onClose={onClose}
      actions={
        <Button variant="primary" onClick={onClose}>
          {t('agent.assistants.done')}
        </Button>
      }
    >
      <p className="topos-setting-description">{t('agent.webSearch.description')}</p>
      {settings && (
        <>
          <section>
            <div className="topos-agents-heading-row">
              <h4 className="topos-agents-capability-title">{t('agent.webSearch.providers')}</h4>
              <Button size="sm" icon="plus" onClick={(event) => setMenu(event.currentTarget)}>
                {t('agent.webSearch.add')}
              </Button>
            </div>
            <ul className="topos-agents-list">
              {settings.providers.map((provider) => {
                const chosen = provider.id === activeProvider(settings)?.id
                return (
                  <ListRow
                    key={provider.id}
                    title={provider.name}
                    note={
                      'apiKey' in provider && !provider.apiKey && provider.type !== 'anysearch' ? t('agent.webSearch.noKey') : undefined
                    }
                    tone="danger"
                    leading={
                      <input
                        type="radio"
                        name="web-search-provider"
                        aria-label={t('agent.webSearch.use', { name: provider.name })}
                        checked={chosen}
                        onChange={() => void save({ ...settings, defaultProviderId: provider.id })}
                      />
                    }
                  >
                    <IconButton
                      icon="pencil"
                      size="sm"
                      label={t('agent.webSearch.edit', { name: provider.name })}
                      onClick={() => setEditing(provider)}
                    />
                    <IconButton
                      icon="trash"
                      size="sm"
                      label={t('agent.webSearch.remove', { name: provider.name })}
                      onClick={() => void save({ ...settings, providers: settings.providers.filter(({ id }) => id !== provider.id) })}
                    />
                  </ListRow>
                )
              })}
            </ul>
            {settings.providers.length === 0 && <p className="topos-agents-empty">{t('agent.webSearch.none')}</p>}
          </section>
          {(
            [
              ['resultSize', 1, 50, 1],
              ['searchTimeoutMs', 1, 120, 1000],
              ['scrapeTimeoutMs', 1, 120, 1000],
            ] as const
          ).map(([key, min, max, scale]) => (
            <SettingRow key={key} label={t(`agent.webSearch.${key}`)} description={t(`agent.webSearch.${key}Description`)}>
              <NumberField
                label={t(`agent.webSearch.${key}`)}
                value={settings[key] / scale}
                min={min}
                max={max}
                unit={scale === 1 ? undefined : t('agent.webSearch.seconds')}
                onChange={(value) => void save({ ...settings, [key]: value * scale })}
              />
            </SettingRow>
          ))}
        </>
      )}
      {menu && (
        <Menu
          label={t('agent.webSearch.add')}
          at={menu}
          onClose={() => setMenu(null)}
          entries={WEB_SEARCH_PROVIDER_TYPES.map((type) => ({
            id: type,
            label: typeName(type),
            run: () => setEditing(newWebSearchProvider(type, crypto.randomUUID())),
          }))}
        />
      )}
      {editing && settings && (
        <ProviderDialog
          ctx={ctx}
          provider={editing}
          onSave={(next) => {
            const known = settings.providers.some(({ id }) => id === next.id)
            const work = api.saveWebSearch({
              ...settings,
              providers: known ? settings.providers.map((one) => (one.id === next.id ? next : one)) : [...settings.providers, next],
            })
            return failure(work.then(setSettings))
          }}
          onClose={() => setEditing(null)}
        />
      )}
    </Dialog>
  )
}

type Field =
  | { key: string; kind: 'text' | 'secret' | 'list' | 'switch' | 'prompt'; optional?: boolean }
  | { key: string; kind: 'choice'; values: readonly string[] }

const KEY: Field = { key: 'apiKey', kind: 'secret' }
const SCRAPES: Field = { key: 'scrapes', kind: 'switch' }
const ASKED_MODEL: Field[] = [
  KEY,
  { key: 'model', kind: 'text' },
  { key: 'baseUrl', kind: 'text' },
  { key: 'systemPrompt', kind: 'prompt' },
]

/** What each kind of provider is asked for. */
const FIELDS: Record<WebSearchProviderType, Field[]> = {
  tavily: [KEY, { key: 'depth', kind: 'choice', values: ['basic', 'advanced'] }, SCRAPES],
  jina: [KEY, { key: 'searchUrl', kind: 'text' }, { key: 'scrapeUrl', kind: 'text' }, SCRAPES],
  searxng: [
    { key: 'baseUrl', kind: 'text' },
    { key: 'language', kind: 'text' },
    { key: 'engines', kind: 'list' },
    { key: 'username', kind: 'text', optional: true },
    { key: 'password', kind: 'secret', optional: true },
  ],
  bing: [],
  'gemini-grounding': ASKED_MODEL,
  grok: [...ASKED_MODEL, { key: 'searchesX', kind: 'switch' }],
  zhipu: [
    KEY,
    { key: 'engine', kind: 'choice', values: ZHIPU_ENGINES },
    { key: 'contentSize', kind: 'choice', values: ['medium', 'high'] },
    { key: 'recency', kind: 'choice', values: ZHIPU_RECENCIES },
    { key: 'domain', kind: 'text', optional: true },
  ],
  exa: [KEY],
  anysearch: [{ ...KEY, optional: true }],
  deepseek: [KEY, SCRAPES],
}

function ProviderDialog({
  ctx,
  provider,
  onSave,
  onClose,
}: {
  ctx: Context
  provider: WebSearchProvider
  /** Gives why it could not be kept. */
  onSave(provider: WebSearchProvider): Promise<string | null>
  onClose(): void
}) {
  const t = useT(ctx)
  const [draft, setDraft] = useState<Record<string, unknown>>({ ...provider })
  const [error, setError] = useState<string | null>(null)
  const set = (key: string, value: unknown) => setDraft((current) => ({ ...current, [key]: value }))
  const control = (field: Field) => {
    const label = t(`agent.webSearch.field.${field.key}`)
    const value = draft[field.key]
    switch (field.kind) {
      case 'switch':
        return <Switch label={label} checked={value === true} onChange={(on) => set(field.key, on)} />
      case 'choice':
        return (
          <Select
            label={label}
            value={String(value)}
            options={field.values.map((value) => ({ value, label: t(`agent.webSearch.value.${value}`) }))}
            onChange={(next) => set(field.key, next)}
          />
        )
      default:
        return (
          <TextField
            label={label}
            showLabel={false}
            spellCheck={false}
            autoComplete="off"
            placeholder={'optional' in field && field.optional ? t('agent.webSearch.optional') : undefined}
            value={field.kind === 'list' ? (value as string[]).join(',') : String(value)}
            onFocus={(event) => field.kind === 'secret' && event.target.select()}
            onChange={(next) => set(field.key, field.kind === 'list' ? next.split(',').map((part) => part.trim()) : next)}
          />
        )
    }
  }
  const save = async () => {
    const engines = draft.engines as string[] | undefined
    const next = { ...draft, ...(engines ? { engines: engines.filter(Boolean) } : {}) } as unknown as WebSearchProvider
    const problem = await onSave(next)
    if (problem === null) onClose()
    else setError(problem)
  }
  return (
    <Dialog
      width="wide"
      title={provider.name}
      onClose={onClose}
      actions={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('agent.assistants.cancel')}
          </Button>
          <Button variant="primary" onClick={() => void save()}>
            {t('agent.assistants.save')}
          </Button>
        </>
      }
    >
      <SettingRow label={t('agent.assistants.name')}>
        <TextField label={t('agent.assistants.name')} showLabel={false} value={String(draft.name)} onChange={(name) => set('name', name)} />
      </SettingRow>
      {provider.type === 'bing' && <p className="topos-setting-description">{t('agent.webSearch.bingDescription')}</p>}
      {FIELDS[provider.type].map((field) =>
        field.kind === 'prompt' ? (
          <TextArea
            key={field.key}
            label={t(`agent.webSearch.field.${field.key}`)}
            rows={4}
            value={String(draft[field.key])}
            onChange={(text) => set(field.key, text)}
          />
        ) : (
          <SettingRow
            key={field.key}
            label={t(`agent.webSearch.field.${field.key}`)}
            description={field.key === 'scrapes' ? t('agent.webSearch.field.scrapesDescription') : undefined}
          >
            {control(field)}
          </SettingRow>
        ),
      )}
      {error && (
        <p className="topos-field-note" data-tone="danger" role="alert">
          {error}
        </p>
      )}
    </Dialog>
  )
}
