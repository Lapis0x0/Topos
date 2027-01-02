import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import {
  closestCenter,
  defaultDropAnimationSideEffects,
  DndContext,
  DragOverlay,
  getClientRect,
  KeyboardSensor,
  MeasuringStrategy,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core'
import {
  arrayMove,
  rectSortingStrategy,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { layerRoot } from './layer.ts'
import { motion } from './motion.ts'

/** How long a click after a drop is still the end of the drag. */
const DROP_CLICK_MS = 250

/** Past the landing and the flash, as the stylesheet times them. */
const FLASH_MS = 1000

/** The item dropped last, while it flashes. */
const Dropped = createContext<string | null>(null)

/** How things move aside and land; nothing moves under reduced motion. */
function sortMotion() {
  const { enter, easeOut, rise } = motion('panel')
  return rise === 0 ? null : { duration: enter, easing: easeOut }
}

const MEASURING = {
  // one that folds as it is lifted lets the others move up
  droppable: { strategy: MeasuringStrategy.Always },
  // the lifted copy is drawn larger: it lands by its own size
  dragOverlay: { measure: (node: HTMLElement) => getClientRect(node, { ignoreTransform: true }) },
}

export interface SortableProps<T> {
  items: readonly T[]
  idOf(item: T): string
  /** Laid out in rows and columns; a list otherwise. */
  grid?: boolean
  /** With the keyboard too: for items that give `attributes` to what takes the focus. */
  keyboard?: boolean
  /** What follows the pointer, marked `topos-lifted`, while the item's place stays empty. Without it the item itself does. */
  lifted?(item: T): ReactNode
  onLift?(id: string): void
  onMove(from: number, to: number): Promise<unknown> | void
  /** Gets the items in the order to show them in. */
  children(items: readonly T[]): ReactNode
}

/** Items the person drags into order. Each of them calls `useSortableItem`. */
export function Sortable<T>({ items, idOf, grid, keyboard, lifted, onLift, onMove, children }: SortableProps<T>) {
  const ids = items.map(idOf)
  const key = ids.join('\n')
  // the order dropped in, shown until the saved one comes back: it would jump back for a moment otherwise
  const [pending, setPending] = useState<{ from: string; order: string[] } | null>(null)
  const byId = new Map(items.map((item) => [idOf(item), item]))
  const shown = pending?.from === key ? pending.order.map((id) => byId.get(id)!) : items
  const [active, setActive] = useState<string | null>(null)
  const [dropped, setDropped] = useState<string | null>(null)
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const keys = useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    // a swipe still scrolls
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
    keyboard ? keys : null,
  )
  useEffect(() => {
    if (dropped === null) return
    const timer = setTimeout(() => setDropped(null), FLASH_MS)
    return () => clearTimeout(timer)
  }, [dropped])

  const drop = ({ active, over }: DragEndEvent) => {
    setActive(null)
    if (!over || over.id === active.id) return
    const order = shown.map(idOf)
    const [from, to] = [order.indexOf(String(active.id)), order.indexOf(String(over.id))]
    if (from < 0 || to < 0) return
    setPending({ from: key, order: arrayMove(order, from, to) })
    setDropped(String(active.id))
    void Promise.resolve(onMove(from, to)).catch(() => setPending(null))
  }
  const held = active === null ? undefined : byId.get(active)
  const landing = sortMotion()
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      measuring={MEASURING}
      onDragStart={({ active }) => {
        setActive(String(active.id))
        onLift?.(String(active.id))
      }}
      onDragEnd={drop}
      onDragCancel={() => setActive(null)}
    >
      <SortableContext items={shown.map(idOf)} strategy={grid ? rectSortingStrategy : verticalListSortingStrategy}>
        <Dropped.Provider value={dropped}>{children(shown)}</Dropped.Provider>
      </SortableContext>
      {lifted && <span ref={setAnchor} hidden />}
      {lifted &&
        anchor &&
        createPortal(
          <DragOverlay
            // the copy may be smaller than what it was lifted from
            style={{ height: 'auto' }}
            dropAnimation={
              landing && {
                ...landing,
                sideEffects: defaultDropAnimationSideEffects({
                  className: { dragOverlay: 'topos-landing' },
                  // the place stays empty until the copy is there
                  styles: { active: { opacity: '0' } },
                }),
              }
            }
          >
            {held !== undefined && lifted(held)}
          </DragOverlay>,
          layerRoot(anchor),
        )}
    </DndContext>
  )
}

/** What makes an element an item of a `Sortable`: spread `item` on it, and `listeners` on what it is dragged by. */
export function useSortableItem(id: string, { disabled }: { disabled?: boolean } = {}) {
  const transition = useMemo(() => sortMotion(), [])
  const sortable = useSortable({ id, disabled, transition })
  const dropped = useContext(Dropped) === id
  const until = useRef(0)
  useEffect(() => {
    if (sortable.isDragging) return () => void (until.current = Date.now() + DROP_CLICK_MS)
  }, [sortable.isDragging])
  return {
    item: {
      ref: sortable.setNodeRef,
      // moved, never stretched: items differ in size
      // (and inline, a transition would replace those of the stylesheet)
      style: {
        transform: CSS.Translate.toString(sortable.transform),
        transition: sortable.transition && `${sortable.transition}, background-color 120ms ease, box-shadow 120ms ease`,
      },
      'data-dragging': sortable.isDragging || undefined,
      'data-dropped': (dropped && !sortable.isDragging) || undefined,
    },
    listeners: sortable.listeners,
    attributes: sortable.attributes,
    /** Whether a click is only the end of a drag. */
    justDropped: () => Date.now() < until.current,
  }
}
