import { useEffect, useLayoutEffect, useRef, useState, type ReactElement } from 'react'
import { createPortal } from 'react-dom'
import { useExitAnimation } from './motion.ts'

/** How long the pointer rests before a tooltip shows. Keyboard focus shows it at once. */
export const TOOLTIP_DELAY = 600
/** Beside a column of icons, which are told apart by their tooltips. */
const COLUMN_DELAY = 300

export type TooltipSide = 'bottom' | 'right'

export interface TooltipProps {
  label: string
  /** A key combination, already formatted (`⌘N`). */
  hint?: string
  /** Where it shows. Default `bottom`; `right` for controls stacked in a column. */
  side?: TooltipSide
  /** One focusable element; the tooltip describes it. */
  children: ReactElement
}

/**
 * A short label under a control, for pointer and keyboard users who see the
 * screen. It never holds anything interactive, and it adds nothing for screen
 * readers: the control already carries its name (`aria-label`).
 */
export function Tooltip({ label, hint, side = 'bottom', children }: TooltipProps) {
  const anchor = useRef<HTMLSpanElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const [at, setAt] = useState<{ x: number; y: number } | null>(null)

  useEffect(() => () => clearTimeout(timer.current), [])

  const show = () => {
    const box = anchor.current?.getBoundingClientRect()
    if (!box) return
    setAt(side === 'right' ? { x: box.right + 8, y: box.top + box.height / 2 } : { x: box.left + box.width / 2, y: box.bottom + 6 })
  }
  const hide = () => {
    clearTimeout(timer.current)
    setAt(null)
  }

  return (
    <span
      ref={anchor}
      className="topos-tooltip-anchor"
      onPointerEnter={() => {
        clearTimeout(timer.current)
        timer.current = setTimeout(show, side === 'right' ? COLUMN_DELAY : TOOLTIP_DELAY)
      }}
      onPointerLeave={hide}
      onPointerDown={hide}
      onFocus={(event) => {
        if (event.target.matches(':focus-visible')) show()
      }}
      onBlur={hide}
    >
      {children}
      {at && <TooltipBubble label={label} hint={hint} at={at} side={side} />}
    </span>
  )
}

/** The label itself, at a point. For controls React did not make, whose view decides when it shows; anything else uses `Tooltip`. */
export function TooltipBubble({
  label,
  hint,
  at,
  side = 'bottom',
}: {
  label: string
  hint?: string
  at: { x: number; y: number }
  side?: TooltipSide
}) {
  const ref = useRef<HTMLSpanElement>(null)
  useExitAnimation(ref, { size: 'pop' })
  const [left, setLeft] = useState(at.x)
  // centered under its control, but never past the window's sides
  useLayoutEffect(() => {
    const half = (ref.current?.offsetWidth ?? 0) / 2 + 8
    setLeft(Math.max(half, Math.min(at.x, window.innerWidth - half)))
  }, [at.x, label, hint])
  return createPortal(
    <span ref={ref} role="tooltip" className="topos-tooltip" data-side={side} style={{ left: side === 'right' ? at.x : left, top: at.y }}>
      {label}
      {hint && <span className="topos-tooltip-hint">{hint}</span>}
    </span>,
    document.body,
  )
}
