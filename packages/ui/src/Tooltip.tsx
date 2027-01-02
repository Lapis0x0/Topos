import { useEffect, useRef, useState, type ReactElement } from 'react'
import { createPortal } from 'react-dom'
import { layerRoot, useLayer } from './layer.ts'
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
  const [shown, setShown] = useState<Element | null>(null)

  useEffect(() => () => clearTimeout(timer.current), [])

  const show = () => setShown(anchor.current)
  const hide = () => {
    clearTimeout(timer.current)
    setShown(null)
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
      {shown && <TooltipBubble label={label} hint={hint} anchor={shown} side={side} />}
    </span>
  )
}

/** The label itself, at `anchor`. For controls React did not make, whose view decides when it shows; anything else uses `Tooltip`. */
export function TooltipBubble({
  label,
  hint,
  anchor,
  side = 'bottom',
}: {
  label: string
  hint?: string
  anchor: Element
  side?: TooltipSide
}) {
  const ref = useRef<HTMLSpanElement>(null)
  useExitAnimation(ref, { size: 'pop' })
  useLayer(ref, anchor, side, side === 'right' ? 8 : 6)
  return createPortal(
    <span ref={ref} role="tooltip" className="topos-tooltip">
      {label}
      {hint && <span className="topos-tooltip-hint">{hint}</span>}
    </span>,
    layerRoot(anchor),
  )
}
