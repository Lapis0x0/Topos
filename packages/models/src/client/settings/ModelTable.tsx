import type { ReactNode } from 'react'
import { closestCenter, DndContext, type DragEndEvent } from '@dnd-kit/core'
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable'
import type { Context } from '@topos/cordis'
import { useT } from '@topos/core/client'
import { Icon, IconButton } from '@topos/ui'
import { modelName, type ChatModel, type EmbeddingModel } from '../../shared/index.ts'
import { GRIP } from './icons.ts'
import { useRowSensors, useSortableRow } from './sortable.tsx'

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
  onMove(from: number, to: number): void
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
  const sensors = useRowSensors()
  const ids = models.map(({ model }) => model)
  const drop = ({ active, over }: DragEndEvent) => {
    if (over && over.id !== active.id) onMove(ids.indexOf(String(active.id)), ids.indexOf(String(over.id)))
  }
  return (
    <div className="topos-models-list">
      <div className="topos-models-list-head">
        <span className="topos-setting-label">{title}</span>
        <div className="topos-models-list-actions">{actions}</div>
      </div>
      {models.length === 0 ? (
        <p className="topos-setting-empty">{empty}</p>
      ) : (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={drop}>
          <SortableContext items={ids} strategy={verticalListSortingStrategy}>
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
          </SortableContext>
        </DndContext>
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
  const { row, listeners } = useSortableRow(model.model)
  return (
    <tr {...row} {...listeners} data-model={model.model}>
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
