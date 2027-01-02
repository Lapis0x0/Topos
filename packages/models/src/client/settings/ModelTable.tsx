import type { ReactNode } from 'react'
import type { Context } from '@topos/cordis'
import { useT } from '@topos/core/client'
import { Icon, IconButton } from '@topos/ui'
import { Sortable, useSortableItem } from '@topos/ui/sortable'
import { modelName, type ChatModel, type EmbeddingModel } from '../../shared/index.ts'
import { GRIP } from './icons.ts'

interface ModelTableProps<T> {
  ctx: Context
  title: string
  /** Beside the title. */
  actions: ReactNode
  models: readonly T[]
  empty: string
  /** The column that is only this kind's. */
  column: string
  cell(model: T): ReactNode
  onMove(from: number, to: number): Promise<unknown>
  onEdit(model: T): void
  onRemove(model: T): void
}

/** The models of one kind a provider has, in the person's order. */
export function ModelTable<T extends ChatModel | EmbeddingModel>({
  ctx,
  title,
  actions,
  models,
  empty,
  column,
  cell,
  onMove,
  onEdit,
  onRemove,
}: ModelTableProps<T>) {
  const t = useT(ctx)
  return (
    <div className="topos-models-list">
      <div className="topos-models-list-head">
        <span className="topos-setting-label">{title}</span>
        <div className="topos-models-list-actions">{actions}</div>
      </div>
      {models.length === 0 ? (
        <p className="topos-setting-empty">{empty}</p>
      ) : (
        <Sortable items={models} idOf={({ model }) => model} onMove={onMove}>
          {(models) => (
            <table className="topos-models-table" aria-label={title}>
              <thead>
                <tr>
                  <th className="topos-models-table-grip" />
                  <th>{t('models.chat.name')}</th>
                  <th>{t('models.chat.id')}</th>
                  <th className="topos-models-table-own">{column}</th>
                  <th className="topos-models-table-actions">{t('models.actions')}</th>
                </tr>
              </thead>
              <tbody>
                {models.map((model) => (
                  <ModelRow
                    key={model.model}
                    ctx={ctx}
                    model={model}
                    cell={cell(model)}
                    onEdit={() => onEdit(model)}
                    onRemove={() => onRemove(model)}
                  />
                ))}
              </tbody>
            </table>
          )}
        </Sortable>
      )}
    </div>
  )
}

interface ModelRowProps {
  ctx: Context
  model: ChatModel | EmbeddingModel
  cell: ReactNode
  onEdit(): void
  onRemove(): void
}

function ModelRow({ ctx, model, cell, onEdit, onRemove }: ModelRowProps) {
  const t = useT(ctx)
  const { item, listeners } = useSortableItem(model.model)
  return (
    <tr {...item} {...listeners} className="topos-sortable-row" data-model={model.model}>
      <td className="topos-models-grip" title={t('models.drag')}>
        <Icon icon={GRIP} size={14} />
      </td>
      <td title={modelName(model)}>{modelName(model)}</td>
      <td title={model.model}>{model.model}</td>
      <td>{cell}</td>
      <td>
        <span className="topos-models-row-actions">
          <IconButton icon="pencil" size="sm" label={t('models.editModel')} onClick={onEdit} />
          <IconButton icon="trash" size="sm" label={t('models.test.remove')} onClick={onRemove} />
        </span>
      </td>
    </tr>
  )
}
