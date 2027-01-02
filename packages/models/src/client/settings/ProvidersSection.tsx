import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Context } from '@topos/cordis'
import { useT } from '@topos/core/client'
import { Sortable, useSortableItem } from '@topos/ui/sortable'
import { Button, Icon, IconButton, SettingCard, Switch } from '@topos/ui'
import {
  isEnabled,
  isModel,
  refOf,
  type ChatModel,
  type EmbeddingModel,
  type ModelProvider,
  type ProviderPreset,
} from '../../shared/index.ts'
import { editModels, isChosen, movedItem, movedWithin, providerRemoved, type Edit } from '../edits.ts'
import { ChatModelForm } from './ChatModelForm.tsx'
import { ConnectivityTest } from './ConnectivityTest.tsx'
import { useModelsConfig } from './controls.tsx'
import { EmbeddingModelForm } from './EmbeddingModelForm.tsx'
import { ACTIVITY } from './icons.ts'
import { ModelTable } from './ModelTable.tsx'
import { ProviderForm } from './ProviderForm.tsx'
import { ProviderPicker } from './ProviderPicker.tsx'

/** The dialog open over the section. */
type Open =
  | { dialog: 'pick' }
  | { dialog: 'provider'; preset?: ProviderPreset; provider?: ModelProvider }
  | { dialog: 'chat'; provider: ModelProvider; model?: ChatModel }
  | { dialog: 'embedding'; provider: ModelProvider; model?: EmbeddingModel }
  | { dialog: 'test'; provider: ModelProvider }

/** How long a provider waits for the second word before it is no longer to be deleted. */
const CONFIRM_MS = 5000

/** The providers and their models: add, change, sort, try out and remove them. */
export function ProvidersSection({ ctx }: { ctx: Context }) {
  const t = useT(ctx)
  const config = useModelsConfig(ctx)
  const { providers } = config
  const [open, setOpen] = useState<Open | null>(null)
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set())
  const [deleting, setDeleting] = useState<string | null>(null)
  const close = () => setOpen(null)

  const say = (message: string) => void ctx.notifications.show({ message, tone: 'danger' })
  const edit = (change: Edit) => void editModels(ctx, change).catch((error: unknown) => say((error as Error).message))
  const expand = (id: string, on: boolean) =>
    setExpanded((current) => {
      const next = new Set(current)
      if (on) next.add(id)
      else next.delete(id)
      return next
    })
  const remove = ({ id }: ModelProvider) => {
    setDeleting(null)
    edit(providerRemoved(id))
    void ctx.remote
      .service('models')
      .forgetSecrets(id)
      .catch((error: unknown) => say((error as Error).message))
  }
  const save = (change: Edit) =>
    editModels(ctx, change).catch((error: unknown) => {
      say((error as Error).message)
      // the order goes back
      throw error
    })
  const countsOf = ({ id }: ModelProvider) => ({
    chat: config.chatModels.filter(({ providerId }) => providerId === id).length,
    embedding: config.embeddingModels.filter(({ providerId }) => providerId === id).length,
  })

  return (
    <SettingCard
      title={t('models.providers.title')}
      description={t('models.providers.count', { count: providers.length })}
      action={
        <Button variant="primary" size="sm" onClick={() => setOpen({ dialog: 'pick' })}>
          {t('models.providers.add')}
        </Button>
      }
    >
      <div className="topos-setting-block topos-models-providers">
        <Sortable
          items={providers}
          idOf={({ id }) => id}
          lifted={(provider) => (
            <div className="topos-models-provider topos-sortable-group topos-lifted">
              <ProviderHead ctx={ctx} provider={provider} counts={countsOf(provider)} />
            </div>
          )}
          // an open one folds as it is lifted
          onLift={(id) => expand(id, false)}
          onMove={(from, to) => save((current) => ({ providers: movedItem(current.providers, from, to) }))}
        >
          {(providers) =>
            providers.map((provider) => {
              const chat = config.chatModels.filter(({ providerId }) => providerId === provider.id)
              const embedding = config.embeddingModels.filter(({ providerId }) => providerId === provider.id)
              return (
                <ProviderRow
                  key={provider.id}
                  ctx={ctx}
                  provider={provider}
                  counts={countsOf(provider)}
                  expanded={expanded.has(provider.id)}
                  deleting={deleting === provider.id}
                  onToggle={() => expand(provider.id, !expanded.has(provider.id))}
                  onEdit={() => setOpen({ dialog: 'provider', provider })}
                  onDelete={(ask) => setDeleting(ask ? provider.id : null)}
                  onDeleteSure={() => remove(provider)}
                >
                  <ModelTable
                    ctx={ctx}
                    title={t('models.chat.title')}
                    empty={t('models.chat.empty')}
                    models={chat}
                    column={t('models.enabled')}
                    cell={(model) => (
                      <Switch
                        label={t('models.enabled')}
                        checked={isEnabled(model)}
                        onChange={(on) => {
                          if (!on && isChosen(config, model)) return say(t('models.chosen.enabled'))
                          edit(({ chatModels }) => ({
                            chatModels: chatModels.map((other) =>
                              isModel(refOf(model))(other) ? { ...other, enabled: on ? undefined : false } : other,
                            ),
                          }))
                        }}
                      />
                    )}
                    actions={
                      <>
                        <Button size="sm" icon={ACTIVITY} onClick={() => setOpen({ dialog: 'test', provider })}>
                          {t('models.test.title')}
                        </Button>
                        <Button size="sm" icon="plus" onClick={() => setOpen({ dialog: 'chat', provider })}>
                          {t('models.chat.add')}
                        </Button>
                      </>
                    }
                    onMove={(from, to) => save(({ chatModels }) => ({ chatModels: movedWithin(chatModels, provider.id, from, to) }))}
                    onEdit={(model) => setOpen({ dialog: 'chat', provider, model })}
                    onRemove={(model) => {
                      if (isChosen(config, model)) return say(t('models.chosen.keep'))
                      edit(({ chatModels }) => ({ chatModels: chatModels.filter((other) => !isModel(refOf(model))(other)) }))
                    }}
                  />
                  <ModelTable
                    ctx={ctx}
                    title={t('models.embedding.title')}
                    empty={t(provider.api === 'anthropic' ? 'models.embedding.unsupported' : 'models.embedding.empty')}
                    models={embedding}
                    column={t('models.embedding.dimension')}
                    cell={({ dimension }) => dimension}
                    actions={
                      provider.api !== 'anthropic' && (
                        <Button size="sm" icon="plus" onClick={() => setOpen({ dialog: 'embedding', provider })}>
                          {t('models.embedding.add')}
                        </Button>
                      )
                    }
                    onMove={(from, to) =>
                      save(({ embeddingModels }) => ({ embeddingModels: movedWithin(embeddingModels, provider.id, from, to) }))
                    }
                    onEdit={(model) => setOpen({ dialog: 'embedding', provider, model })}
                    onRemove={(model) =>
                      edit(({ embeddingModels }) => ({ embeddingModels: embeddingModels.filter((other) => !isModel(refOf(model))(other)) }))
                    }
                  />
                </ProviderRow>
              )
            })
          }
        </Sortable>
        {providers.length === 0 && <p className="topos-setting-empty">{t('models.providers.empty')}</p>}
      </div>

      {open?.dialog === 'pick' && <ProviderPicker ctx={ctx} onPick={(preset) => setOpen({ dialog: 'provider', preset })} onClose={close} />}
      {open?.dialog === 'provider' && (
        <ProviderForm
          ctx={ctx}
          preset={open.preset}
          provider={open.provider}
          onClose={(saved) => {
            close()
            // a new one has no models yet: show where to add them
            if (saved && !open.provider) expand(saved.id, true)
          }}
        />
      )}
      {open?.dialog === 'chat' && <ChatModelForm ctx={ctx} provider={open.provider} model={open.model} onClose={close} />}
      {open?.dialog === 'embedding' && <EmbeddingModelForm ctx={ctx} provider={open.provider} model={open.model} onClose={close} />}
      {open?.dialog === 'test' && <ConnectivityTest ctx={ctx} provider={open.provider} onClose={close} />}
    </SettingCard>
  )
}

interface ProviderRowProps {
  ctx: Context
  provider: ModelProvider
  counts: { chat: number; embedding: number }
  expanded: boolean
  /** Whether it asks if it is really to be deleted. */
  deleting: boolean
  onToggle(): void
  onEdit(): void
  onDelete(ask: boolean): void
  onDeleteSure(): void
  children: ReactNode
}

function ProviderRow({ ctx, provider, counts, expanded, deleting, onToggle, onEdit, onDelete, onDeleteSure, children }: ProviderRowProps) {
  const t = useT(ctx)
  const { item, listeners, justDropped } = useSortableItem(provider.id)
  const confirm = useRef<HTMLDivElement>(null)
  const cancel = useRef(onDelete)
  useEffect(() => {
    cancel.current = onDelete
  })

  useEffect(() => {
    if (!deleting) return
    const back = () => cancel.current(false)
    const timer = setTimeout(back, CONFIRM_MS)
    const press = (event: PointerEvent) => !confirm.current?.contains(event.target as Node) && back()
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      // it takes back the question, and leaves open what the settings are in
      event.preventDefault()
      back()
    }
    document.addEventListener('pointerdown', press)
    document.addEventListener('keydown', key, true)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('pointerdown', press)
      document.removeEventListener('keydown', key, true)
    }
  }, [deleting])

  return (
    <div {...item} className="topos-models-provider topos-sortable-group" data-provider={provider.name}>
      <ProviderHead
        ctx={ctx}
        provider={provider}
        counts={counts}
        expanded={expanded}
        listeners={listeners}
        onToggle={() => !justDropped() && onToggle()}
        onEdit={onEdit}
        onDelete={() => onDelete(true)}
      />
      {deleting && (
        <div ref={confirm} role="alertdialog" aria-label={t('models.providers.delete')} className="topos-models-confirm">
          <div className="topos-models-confirm-text">
            <div className="topos-models-confirm-title">{t('models.providers.deleteTitle', { name: provider.name })}</div>
            <div className="topos-setting-description">{t('models.providers.deleteDescription', counts)}</div>
          </div>
          <span className="topos-models-list-actions">
            <Button size="sm" onClick={() => onDelete(false)}>
              {t('models.cancel')}
            </Button>
            <Button size="sm" variant="danger" onClick={onDeleteSure}>
              {t('models.providers.deleteSure')}
            </Button>
          </span>
        </div>
      )}
      {expanded && <div className="topos-models-provider-body">{children}</div>}
    </div>
  )
}

/** The line that stays of a provider when it is folded, and all there is of the copy that is dragged. */
function ProviderHead({
  ctx,
  provider,
  counts,
  expanded = false,
  listeners,
  onToggle,
  onEdit,
  onDelete,
}: {
  ctx: Context
  provider: ModelProvider
  counts: { chat: number; embedding: number }
  expanded?: boolean
  listeners?: ReturnType<typeof useSortableItem>['listeners']
  onToggle?(): void
  onEdit?(): void
  onDelete?(): void
}) {
  const t = useT(ctx)
  return (
    <div className="topos-models-provider-head" {...listeners} onClick={onToggle}>
      {/* a press on it is one on the row around it */}
      <button type="button" className="topos-models-provider-name" aria-expanded={expanded}>
        <Icon icon={expanded ? 'chevronDown' : 'chevronRight'} />
        <span>{provider.name}</span>
      </button>
      <button
        type="button"
        className="topos-models-provider-address"
        onClick={(event) => {
          event.stopPropagation()
          onEdit?.()
        }}
      >
        {provider.baseUrl}
      </button>
      <span className="topos-models-provider-counts">{t('models.providers.models', counts)}</span>
      <span className="topos-models-row-actions" onClick={(event) => event.stopPropagation()}>
        <IconButton icon="settings" size="sm" label={t('models.providers.edit')} onClick={onEdit} />
        <IconButton icon="trash" size="sm" label={t('models.providers.delete')} onClick={onDelete} />
      </span>
    </div>
  )
}
