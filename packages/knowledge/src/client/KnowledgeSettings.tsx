import { useEffect, useState, type MouseEvent } from 'react'
import type { Context } from '@topos/cordis'
import { SettingRow } from '@topos/core/client'
import { Button, Dialog, Icon, IconButton, Menu, Switch, TextField, type MenuEntry } from '@topos/ui'
import { LOCAL_EMBEDDING_PROVIDER, getLocalEmbeddingCatalogEntry } from '../domain/catalog.ts'
import { rulesFromScope } from '../domain/scopeRules.ts'
import type { KnowledgeBase } from '../domain/types.ts'
import type { IndexData } from '../shared/remote.ts'
import type { IndexRun } from '../shared/runs.ts'
import { embeddingKey, type EmbeddingChoice } from '../shared/settings.ts'
import { BaseDialog } from './BaseDialog.tsx'
import { formatBytes, percentOf } from './format.ts'
import { LocalShelf } from './LocalShelf.tsx'
import { scopeText } from './ScopeEditor.tsx'
import { useKnowledge, useService, useStats, type Knowledge } from './service.ts'

/** The knowledge base page of the settings. Shows nothing while the plugin is not loaded. */
export function KnowledgeSettings({ ctx }: { ctx: Context }) {
  const knowledge = useService(ctx)
  return knowledge ? <Page knowledge={knowledge} /> : null
}

const percentOfRun = (run: IndexRun) => (run.totalFiles ? percentOf(run.completedFiles ?? 0, run.totalFiles) : 0)

const time = (at: number) =>
  new Date(at).toLocaleString(undefined, { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })

function Page({ knowledge }: { knowledge: Knowledge }) {
  const { ctx, t, settings, apiModels, state } = useKnowledge(knowledge)
  const stats = useStats(knowledge, state?.indexVersion)
  const [editing, setEditing] = useState<{ base?: KnowledgeBase } | null>(null)
  const [managing, setManaging] = useState(false)
  const [menu, setMenu] = useState<{ at: Element; label: string; entries: MenuEntry[] } | null>(null)
  const { knowledgeBases: bases, enabled, embedding } = settings
  const ids = bases.map(({ id }) => id)

  // the Models tab does not know which model is in use here: it may be gone
  const gone =
    !!embedding &&
    embedding.provider !== LOCAL_EMBEDDING_PROVIDER &&
    !apiModels.some((model) => model.provider === embedding.provider && model.model === embedding.model)

  // a local model that is not on this machine: nothing can be indexed until it is downloaded
  const local = embedding?.provider === LOCAL_EMBEDDING_PROVIDER ? state?.localModels[embedding.model] : undefined
  const absent = local && local.status !== 'ready' ? local : undefined

  const modelLabel = (choice: EmbeddingChoice | null) => {
    if (!choice) return t('noModel')
    if (choice.provider === LOCAL_EMBEDDING_PROVIDER) return getLocalEmbeddingCatalogEntry(choice.model)?.displayName ?? choice.model
    return apiModels.find((model) => model.provider === choice.provider && model.model === choice.model)?.label ?? choice.model
  }

  const openMenu = (event: MouseEvent, label: string, entries: MenuEntry[]) => {
    event.stopPropagation()
    setMenu({ at: event.currentTarget, label, entries })
  }

  const remove = async (base: KnowledgeBase) => {
    const yes = await ctx.dialogs.confirm({
      title: t('delete'),
      message: t('deleteConfirm', { name: base.name }),
      confirmLabel: t('delete'),
      danger: true,
    })
    if (yes) await knowledge.update({ knowledgeBases: knowledge.settings().knowledgeBases.filter(({ id }) => id !== base.id) })
  }

  const enable = async () => {
    if (!embedding || gone) return void ctx.notifications.show({ message: t(gone ? 'modelGone' : 'selectModelFirst') })
    await knowledge.update({ enabled: true })
    await knowledge.api.index(ids, 'sync')
  }

  const disable = async () => {
    await knowledge.api.cancel()
    await knowledge.update({ enabled: false })
  }

  const runs = state?.runs ?? {}
  const active = state?.activeKbId ? runs[state.activeKbId] : undefined
  const busy = !!state?.activeKbId || (state?.queuedKbIds.length ?? 0) > 0
  const indexed = Object.values(stats).reduce((sum, base) => sum + base.files, 0)
  const pending = Object.values(stats).reduce((sum, base) => sum + (base.pending ?? 0), 0)
  const attention = absent ? 0 : ids.filter((id) => runs[id]?.status === 'failed' || runs[id]?.status === 'retry_scheduled').length

  const statusText = () => {
    if (gone) return [t('modelGone'), t('modelGoneSub', { model: embedding.model })]
    if (!enabled) return [t('disabled'), t('disabledSub')]
    if (absent) {
      if (absent.status === 'downloading') {
        return [t('localDownloading', { percent: percentOf(absent.receivedBytes, absent.totalBytes) }), '']
      }
      if (absent.status === 'failed') return [t('localFailed'), absent.error]
      return [t('localMissing'), t('localMissingSub', { model: modelLabel(embedding) })]
    }
    if (bases.length === 0) return [t('emptyState'), '']
    if (busy && active) {
      const name = bases.find(({ id }) => id === state?.activeKbId)?.name ?? ''
      const doing = active.waitingForRateLimit ? t('waitingRateLimit') : (active.currentFile ?? t('preparing'))
      const queued = state?.queuedKbIds.length ?? 0
      return [t('indexing', { name, percent: percentOfRun(active) }), queued > 0 ? `${doing} · ${t('queuedCount', { n: queued })}` : doing]
    }
    return [
      t('indexedCount', { n: indexed }),
      `${t('count', { n: bases.length })} · ${t('embeddingModelLine', { model: modelLabel(embedding) })}`,
    ]
  }
  const [line, sub] = statusText()

  const problem = (run: IndexRun | undefined): string | undefined => {
    // said once, above: not as each base's failure
    if (!run || absent) return undefined
    const text = run.failureKind === 'interrupted' ? t('interrupted') : (run.failureMessage ?? '')
    if (run.status === 'retry_scheduled') return t('retryAt', { time: time(run.retryAt ?? 0), message: text })
    if (run.status === 'failed') return run.failureKind === 'interrupted' ? text : t('failed', { message: text })
    if (run.permanentFailedPaths?.length) return t('refused', { n: run.permanentFailedPaths.length })
    return undefined
  }

  const badge = (base: KnowledgeBase) => {
    const run = runs[base.id]
    if (state?.activeKbId === base.id) return 'indexing' as const
    if (state?.queuedKbIds.includes(base.id)) return 'queued' as const
    if (!absent && (run?.status === 'failed' || run?.status === 'retry_scheduled')) return 'attention' as const
    const count = stats[base.id]
    if (count && count.files === 0) return 'empty' as const
    return (count?.pending ?? 0) > 0 ? ('pending' as const) : ('ready' as const)
  }

  return (
    <div className="topos-knowledge-settings">
      <p className="topos-knowledge-hint">{t('settings.desc')}</p>

      <div
        className="topos-knowledge-status"
        data-busy={busy || undefined}
        data-off={!enabled || undefined}
        data-warn={gone || !!absent || undefined}
      >
        <span className="topos-knowledge-dot" />
        <div className="topos-knowledge-status-text">
          <div className="topos-knowledge-status-line">
            {line}
            {enabled && !busy && pending > 0 && <span className="topos-badge">{t('pendingCount', { n: pending })}</span>}
            {enabled && !busy && attention > 0 && (
              <span className="topos-badge" data-tone="danger">
                {t('attentionCount', { n: attention })}
              </span>
            )}
          </div>
          {sub && <div className="topos-knowledge-status-sub">{sub}</div>}
        </div>
        <div className="topos-knowledge-status-actions">
          {!enabled ? (
            <Button size="sm" variant="primary" onClick={() => void enable()}>
              {t('enableAndIndex')}
            </Button>
          ) : absent ? (
            absent.status !== 'downloading' && (
              <Button size="sm" variant="primary" onClick={() => void knowledge.api.download(embedding!.model)}>
                {t('localDownload')}
              </Button>
            )
          ) : bases.length === 0 ? (
            <Button size="sm" variant="primary" onClick={() => setEditing({})}>
              {t('new')}
            </Button>
          ) : (
            <>
              <span className="topos-knowledge-auto">
                {t('autoUpdate')}
                <Switch
                  label={t('autoUpdate')}
                  checked={settings.autoUpdate}
                  onChange={(autoUpdate) => void knowledge.update({ autoUpdate })}
                />
              </span>
              {busy ? (
                <Button size="sm" onClick={() => void knowledge.api.cancel()}>
                  {t('cancelIndex')}
                </Button>
              ) : (
                <Button size="sm" onClick={() => void knowledge.api.index(ids, 'sync')}>
                  {t('updateNow')}
                </Button>
              )}
              <IconButton
                size="sm"
                icon="more"
                label={t('more')}
                onClick={(event) =>
                  openMenu(event, t('more'), [
                    { id: 'rebuild', label: t('rebuildAll'), icon: 'loop', run: () => void knowledge.api.index(ids, 'rebuild') },
                    { id: 'data', label: t('manageData'), run: () => setManaging(true) },
                    { kind: 'separator' },
                    { id: 'disable', label: t('disable'), danger: true, run: () => void disable() },
                  ])
                }
              />
            </>
          )}
        </div>
      </div>

      <div className={enabled ? undefined : 'topos-knowledge-dimmed'}>
        <div className="topos-knowledge-divider">
          <span>{t('title')}</span>
          <Button size="sm" variant="primary" onClick={() => setEditing({})}>
            {t('new')}
          </Button>
        </div>
        <div className="topos-knowledge-grid">
          {bases.map((base) => {
            const count = stats[base.id]
            const run = runs[base.id]
            const kind = badge(base)
            const note = problem(run)
            return (
              <article key={base.id} className="topos-knowledge-base" data-base={base.id} data-state={kind}>
                <div className="topos-knowledge-base-head">
                  <button type="button" className="topos-knowledge-base-name" onClick={() => setEditing({ base })}>
                    {base.name}
                  </button>
                  <span className="topos-badge" data-tone={kind === 'attention' ? 'danger' : undefined}>
                    {kind === 'indexing' && run ? `${t('state.indexing')} ${percentOfRun(run)}%` : t(`state.${kind}`)}
                  </span>
                  <IconButton
                    size="sm"
                    icon="more"
                    label={t('more')}
                    onClick={(event) =>
                      openMenu(event, base.name, [
                        { id: 'edit', label: t('edit'), icon: 'pencil', run: () => setEditing({ base }) },
                        { id: 'rebuild', label: t('rebuildThis'), icon: 'loop', run: () => void knowledge.api.index([base.id], 'rebuild') },
                        { id: 'delete', label: t('delete'), icon: 'trash', danger: true, run: () => void remove(base) },
                      ])
                    }
                  />
                </div>
                {base.description && <div className="topos-knowledge-base-desc">{base.description}</div>}
                <div className="topos-knowledge-base-meta">
                  <span>
                    <Icon icon="folder" size={12} /> {scopeText(t, rulesFromScope(base))}
                  </span>
                  {(count?.pending ?? 0) > 0 && <span>{t('pendingFiles', { n: count!.pending! })}</span>}
                  {run?.status === 'completed' && <span>{t('updatedAt', { time: time(run.updatedAt) })}</span>}
                </div>
                {note && <div className="topos-knowledge-error">{note}</div>}
                <div className="topos-knowledge-numbers">
                  <div>
                    <strong>{count?.files ?? 0}</strong>
                    <span>{t('docs')}</span>
                  </div>
                  <div>
                    <strong>{count?.chunks ?? 0}</strong>
                    <span>{t('chunks')}</span>
                  </div>
                  <div>
                    <strong>{((count?.bytes ?? 0) / 1e6).toFixed(1)}</strong>
                    <span>MB</span>
                  </div>
                </div>
              </article>
            )
          })}
          <button type="button" className="topos-knowledge-create" onClick={() => setEditing({})}>
            <Icon icon="plus" size={20} />
            {t('new')}
          </button>
        </div>
      </div>

      <div className="topos-knowledge-divider">
        <span>{t('embeddingModelShelf')}</span>
        <small>{t('embeddingModelShelfDesc')}</small>
      </div>
      <div className="topos-knowledge-models">
        <ApiRow knowledge={knowledge} />
        <LocalShelf knowledge={knowledge} />
      </div>

      <Advanced knowledge={knowledge} />

      {editing && <BaseDialog knowledge={knowledge} base={editing.base} onClose={() => setEditing(null)} />}
      {managing && <DataDialog knowledge={knowledge} onClose={() => setManaging(false)} />}
      {menu && <Menu label={menu.label} entries={menu.entries} at={menu.at} align="end" onClose={() => setMenu(null)} />}
    </div>
  )
}

/** An API model is chosen first and used only when confirmed: changing the model means building the index anew. */
function ApiRow({ knowledge }: { knowledge: Knowledge }) {
  const { t, settings, apiModels } = useKnowledge(knowledge)
  const current = apiModels.find((model) => model.provider === settings.embedding?.provider && model.model === settings.embedding.model)
  const value = (model: { provider: string; model: string }) => JSON.stringify([model.provider, model.model])
  const [chosen, setChosen] = useState<string>()
  const pending = apiModels.find((model) => value(model) === chosen) ?? current ?? apiModels[0]
  return (
    <div className="topos-knowledge-model" data-current={current ? true : undefined}>
      <div className="topos-knowledge-model-main">
        <div className="topos-knowledge-model-name">
          {t('apiRow')}
          {apiModels.length > 0 && (
            <select
              className="topos-input"
              aria-label={t('apiRow')}
              value={value(pending!)}
              onChange={(event) => setChosen(event.target.value)}
            >
              {apiModels.map((model) => (
                <option key={value(model)} value={value(model)}>
                  {model.label}
                </option>
              ))}
            </select>
          )}
        </div>
        <div className="topos-knowledge-model-meta">
          {apiModels.length === 0 ? t('apiRowNone') : t('apiRowMeta', { dimension: pending?.dimension || '—' })}
        </div>
      </div>
      <div className="topos-knowledge-model-side">
        <Button
          size="sm"
          variant="ghost"
          disabled={!pending || pending === current}
          onClick={() => pending && void knowledge.update({ embedding: { provider: pending.provider, model: pending.model } })}
        >
          {t('setAsCurrent')}
        </Button>
      </div>
    </div>
  )
}

function NumberRow({
  label,
  description,
  value,
  integer,
  min,
  max,
  onChange,
}: {
  label: string
  description: string
  value: number
  integer?: boolean
  min: number
  max?: number
  onChange(value: number): void
}) {
  const [draft, setDraft] = useState(String(value))
  const parse = (text: string) => {
    const number = Number(text)
    return text.trim() !== '' &&
      Number.isFinite(number) &&
      (!integer || Number.isInteger(number)) &&
      number >= min &&
      number <= (max ?? Infinity)
      ? number
      : null
  }
  return (
    <SettingRow label={label} description={description}>
      <TextField
        className="topos-knowledge-number"
        label={label}
        showLabel={false}
        inputMode="decimal"
        value={draft}
        onChange={setDraft}
        // applied when done typing: a chunk size of "1" on the way to "1000" must not reach the index
        onBlur={() => {
          const next = parse(draft)
          if (next === null) setDraft(String(value))
          else if (next !== value) onChange(next)
        }}
        onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
      />
    </SettingRow>
  )
}

function Advanced({ knowledge }: { knowledge: Knowledge }) {
  const { t, settings } = useKnowledge(knowledge)
  const [open, setOpen] = useState(false)
  return (
    <div className="topos-knowledge-advanced">
      <button type="button" className="topos-knowledge-advanced-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon icon={open ? 'chevronDown' : 'chevronRight'} size={12} />
        {t('advanced')}
      </button>
      {open && (
        <>
          <SettingRow label={t('indexPdf')} description={t('indexPdfDesc')}>
            <Switch label={t('indexPdf')} checked={settings.indexPdf} onChange={(indexPdf) => void knowledge.update({ indexPdf })} />
          </SettingRow>
          <NumberRow
            key={settings.chunkSize}
            label={t('chunkSize')}
            description={t('chunkSizeDesc')}
            value={settings.chunkSize}
            integer
            min={100}
            onChange={(chunkSize) => void knowledge.update({ chunkSize })}
          />
          <NumberRow
            key={settings.minSimilarity}
            label={t('minSimilarity')}
            description={t('minSimilarityDesc')}
            value={settings.minSimilarity}
            min={0}
            max={1}
            onChange={(minSimilarity) => void knowledge.update({ minSimilarity })}
          />
          <NumberRow
            key={settings.limit}
            label={t('limit')}
            description={t('limitDesc')}
            value={settings.limit}
            integer
            min={1}
            onChange={(limit) => void knowledge.update({ limit })}
          />
          <NumberRow
            key={settings.concurrency}
            label={t('concurrency')}
            description={t('concurrencyDesc')}
            value={settings.concurrency}
            integer
            min={1}
            max={24}
            onChange={(concurrency) => void knowledge.update({ concurrency })}
          />
        </>
      )}
    </div>
  )
}

/** The indexes on disk, those of models no longer in use included. */
function DataDialog({ knowledge, onClose }: { knowledge: Knowledge; onClose(): void }) {
  const { t, settings } = useKnowledge(knowledge)
  const [data, setData] = useState<IndexData[]>()
  const load = () => void knowledge.api.indexData().then(setData)
  useEffect(load, [knowledge])
  const currentKey = settings.embedding && embeddingKey(settings.embedding)
  return (
    <Dialog title={t('manageData')} width="wide" onClose={onClose} actions={<Button onClick={onClose}>{t('close')}</Button>}>
      {data?.length === 0 && <p className="topos-knowledge-hint">{t('noIndexData')}</p>}
      {data?.map(({ kbId, key, bytes }) => (
        <SettingRow
          key={`${kbId}/${key}`}
          label={settings.knowledgeBases.find(({ id }) => id === kbId)?.name ?? kbId}
          description={`${t('data.model')}: ${key}${key === currentKey ? ` (${t('current')})` : ''} · ${t('data.size')}: ${formatBytes(bytes)}`}
        >
          <Button size="sm" onClick={() => void knowledge.api.removeIndex(kbId, key).then(load)}>
            {t('data.remove')}
          </Button>
        </SettingRow>
      ))}
    </Dialog>
  )
}
