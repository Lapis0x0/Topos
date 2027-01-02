import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core'
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { useState, type ReactNode } from 'react'
import type { Context } from '@topos/cordis'
import { useT } from '@topos/core/client'
import { Button, Dialog, Icon, Tooltip, type IconSource } from '@topos/ui'

const GRIP: IconSource = { path: 'M9 5h.01M9 12h.01M9 19h.01M15 5h.01M15 12h.01M15 19h.01' }
const COPY: IconSource = {
  path: 'M9 9h10a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-8a2 2 0 0 1-2-2zM5 15a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2',
}
const SHOWN: IconSource = { path: 'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12zM15 12a3 3 0 1 1-6 0a3 3 0 1 1 6 0z' }
const HIDDEN: IconSource = {
  path: 'M4 4l16 16M9.9 5.2A10 10 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 4M6.6 6.6A17 17 0 0 0 2 12s3.6 7 10 7a10 10 0 0 0 5.4-1.6M10 10a3 3 0 0 0 4 4',
}

export interface ListItem {
  id: string
  label: string
  icon?: IconSource
  /** Said after the name, in gray. */
  note?: string
  /** It cannot be changed, copied or removed. */
  fixed?: boolean
  /** Whether it shows where it is used; undefined when it always does. */
  shown?: boolean
  /** Items of one group stay together, under its name. */
  group?: string
}

export interface ListEditorProps<T extends { id: string }> {
  ctx: Context
  title: string
  description: string
  items: readonly T[]
  show(item: T): ListItem
  /** A new item, for the person to fill in. */
  create(): T
  copy(item: T): T
  complete(item: T): boolean
  form(item: T, change: (patch: Partial<T>) => void): ReactNode
  toggle?(item: T): T
  /** Moved next to `neighbour`. */
  moved?(item: T, neighbour: T): T
  /** Undefined brings back the built-in ones. */
  save(items: readonly T[] | undefined): void
  onClose(): void
}

/** A list the person puts together: add, change, copy, remove, and drag into order. */
export function ListEditor<T extends { id: string }>({
  ctx,
  title,
  description,
  items,
  show,
  create,
  copy,
  complete,
  form,
  toggle,
  moved = (item) => item,
  save,
  onClose,
}: ListEditorProps<T>) {
  const t = useT(ctx)
  const [editing, setEditing] = useState<T | null>(null)
  const [resetting, setResetting] = useState(false)
  const adding = editing !== null && !items.some(({ id }) => id === editing.id)
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
  const drop = ({ active, over }: DragEndEvent) => {
    const from = items.findIndex(({ id }) => id === active.id)
    const to = items.findIndex(({ id }) => id === over?.id)
    if (from < 0 || to < 0 || from === to) return
    const next = arrayMove([...items], from, to)
    next[to] = moved(items[from]!, items[to]!)
    save(next)
  }
  const editor = editing && (
    <div className="topos-writing-item-form">
      {form(editing, (patch) => setEditing({ ...editing, ...patch }))}
      <div className="topos-writing-item-form-actions">
        <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>
          {t('writing.cancel')}
        </Button>
        <Button
          size="sm"
          variant="primary"
          disabled={!complete(editing)}
          onClick={() => {
            save(adding ? [...items, editing] : items.map((item) => (item.id === editing.id ? editing : item)))
            setEditing(null)
          }}
        >
          {t('writing.save')}
        </Button>
      </div>
    </div>
  )

  return (
    <Dialog
      title={title}
      width="wide"
      onClose={onClose}
      actions={
        <>
          <Button
            variant="ghost"
            onBlur={() => setResetting(false)}
            onClick={() => (resetting ? (save(undefined), setResetting(false)) : setResetting(true))}
          >
            {t(resetting ? 'writing.list.resetConfirm' : 'writing.list.reset')}
          </Button>
          <Button variant="primary" onClick={onClose}>
            {t('writing.list.done')}
          </Button>
        </>
      }
    >
      <div className="topos-writing-list">
        <div className="topos-writing-list-head">
          <p className="topos-setting-description">{description}</p>
          <Button size="sm" icon="plus" onClick={() => setEditing(create())}>
            {t('writing.list.add')}
          </Button>
        </div>
        {adding && editor}
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={drop}>
          <SortableContext items={items.map(({ id }) => id)} strategy={verticalListSortingStrategy}>
            {items.map((item, index) => {
              const shown = show(item)
              const open = editing?.id === item.id
              const heads = shown.group !== undefined && (index === 0 || show(items[index - 1]!).group !== shown.group)
              return (
                <div key={item.id}>
                  {heads && <div className="topos-writing-list-group">{shown.group}</div>}
                  <Row item={shown} sortable={editing === null} dragLabel={t('writing.list.drag', { name: shown.label })}>
                    {shown.shown !== undefined && toggle && (
                      <ItemButton
                        icon={shown.shown ? SHOWN : HIDDEN}
                        label={t(shown.shown ? 'writing.list.hide' : 'writing.list.show')}
                        onClick={() => save(items.map((other) => (other.id === item.id ? toggle(item) : other)))}
                      />
                    )}
                    {!shown.fixed && (
                      <>
                        <ItemButton
                          icon={open ? 'close' : 'pencil'}
                          label={t(open ? 'writing.cancel' : 'writing.list.edit')}
                          onClick={() => setEditing(open ? null : item)}
                        />
                        <ItemButton icon={COPY} label={t('writing.list.copy')} onClick={() => save([...items, copy(item)])} />
                        <ItemButton
                          icon="trash"
                          label={t('writing.list.remove')}
                          onClick={() => save(items.filter(({ id }) => id !== item.id))}
                        />
                      </>
                    )}
                  </Row>
                  {open && editor}
                </div>
              )
            })}
          </SortableContext>
        </DndContext>
      </div>
    </Dialog>
  )
}

function Row({ item, sortable, dragLabel, children }: { item: ListItem; sortable: boolean; dragLabel: string; children: ReactNode }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: item.id, disabled: !sortable })
  return (
    <div
      ref={setNodeRef}
      className="topos-writing-item"
      data-item={item.id}
      data-dragging={isDragging || undefined}
      data-hidden={item.shown === false || undefined}
      style={{ transform: CSS.Translate.toString(transform), transition }}
    >
      <button type="button" className="topos-writing-item-grip" {...attributes} {...listeners} aria-label={dragLabel}>
        <Icon icon={GRIP} size={15} />
      </button>
      {item.icon && <Icon icon={item.icon} size={15} />}
      <span className="topos-writing-item-label">{item.label}</span>
      {item.note && <span className="topos-writing-item-note">{item.note}</span>}
      <span className="topos-writing-toolbar-space" />
      {children}
    </div>
  )
}

function ItemButton({ icon, label, onClick }: { icon: IconSource; label: string; onClick(): void }) {
  return (
    <Tooltip label={label}>
      <button type="button" className="topos-writing-panel-button" aria-label={label} onClick={onClick}>
        <Icon icon={icon} size={14} />
      </button>
    </Tooltip>
  )
}
