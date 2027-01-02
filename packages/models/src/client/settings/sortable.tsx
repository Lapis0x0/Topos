import { useEffect, useRef } from 'react'
import { MouseSensor, TouchSensor, useSensor, useSensors } from '@dnd-kit/core'
import { useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'

/** A short pull lifts a row; on a touch screen a long press does, so that a swipe still scrolls. */
export const useRowSensors = () =>
  useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
  )

/** What makes an element a row that can be dragged to another place in its list. */
export function useSortableRow(id: string) {
  const { listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id,
    transition: { duration: 220, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
  })
  const until = useRef(0)
  useEffect(() => {
    if (isDragging) return () => void (until.current = Date.now() + 250)
  }, [isDragging])
  return {
    row: {
      ref: setNodeRef,
      // moved, never stretched: rows differ in height
      style: { transform: CSS.Translate.toString(transform), transition },
      'data-dragging': isDragging || undefined,
    },
    listeners,
    /** Whether a click is only the end of a drag. */
    justDropped: () => Date.now() < until.current,
  }
}
