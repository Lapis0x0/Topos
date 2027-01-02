import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { Icon } from '@topos/ui'
import type { ResolvedAction } from './actions.ts'

/** How long the pointer rests on the button before the actions open, and how long they wait for it to come back. */
const OPEN_DELAY = 80
const CLOSE_DELAY = 300
const BUTTON = 28
const GAP = 8
const HANDLE = 64
/** How far the handle is dragged before it counts as adjusting the length. */
const DRAG_STARTS = 6

interface Box {
  left: number
  right: number
  top: number
  bottom: number
}

export interface ToolbarProps {
  /** Where the last selected line ends. */
  end: Box
  /** The part of the window the editor is seen in, which everything stays inside of. */
  bounds: Box
  /** The middle of the text column. */
  center: number
  actions: readonly ResolvedAction[]
  label: string
  onAction(action: ResolvedAction): void
  /** Takes over a drag of the length handle; absent where the length cannot be adjusted. */
  onLengthDrag?: { label: string; start(from: number, to: number): void }
}

/** The button at the end of a selection, with the actions it opens, and the handle that adjusts the length. */
export function Toolbar({ end, bounds, center, actions, label, onAction, onLengthDrag }: ToolbarProps) {
  const [open, setOpen] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const hover = (over: boolean) => {
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setOpen(over), over ? OPEN_DELAY : CLOSE_DELAY)
  }

  const left = Math.max(bounds.left + GAP, Math.min(end.right + GAP, bounds.right - BUTTON - GAP))
  const below = end.bottom + GAP
  const top = Math.max(bounds.top + GAP, below + BUTTON > bounds.bottom - GAP ? end.top - BUTTON - GAP : below)

  const menu = useRef<HTMLDivElement>(null)
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null)
  useLayoutEffect(() => {
    const size = open && menu.current?.getBoundingClientRect()
    if (!size) return
    const right = left + BUTTON + GAP

    setPlace({
      left: right + size.width > bounds.right - GAP ? Math.max(bounds.left + GAP, left - size.width - GAP) : right,
      top: Math.max(bounds.top + GAP, Math.min(top, bounds.bottom - size.height - GAP)),
    })
  }, [open, left, top, bounds.left, bounds.right, bounds.top, bounds.bottom])

  return (
    <>
      {onLengthDrag && <LengthHandle left={Math.min(end.right, center) - HANDLE / 2} top={end.bottom + 5} {...onLengthDrag} />}
      <button
        type="button"
        className="topos-writing-selection-button"
        style={{ left, top }}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onPointerEnter={(event) => event.pointerType !== 'touch' && hover(true)}
        onPointerLeave={(event) => event.pointerType !== 'touch' && hover(false)}
        // the editor keeps the focus, and with it the selection
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => {
          clearTimeout(timer.current)
          setOpen(true)
        }}
      >
        <Icon icon="agent" size={14} />
      </button>
      {open && (
        <div
          ref={menu}
          role="menu"
          aria-label={label}
          className="topos-menu topos-writing-selection-menu"
          style={place ?? { visibility: 'hidden' }}
          onPointerEnter={() => hover(true)}
          onPointerLeave={(event) => event.pointerType !== 'touch' && hover(false)}
          onMouseDown={(event) => event.preventDefault()}
        >
          {actions.map((action) => (
            <button
              key={action.id}
              type="button"
              role="menuitem"
              className="topos-menu-item"
              data-action={action.id}
              onClick={() => onAction(action)}
            >
              <span className="topos-menu-label">{action.label}</span>
            </button>
          ))}
        </div>
      )}
    </>
  )
}

function LengthHandle({ left, top, label, start }: { left: number; top: number; label: string; start(from: number, to: number): void }) {
  const pressed = useRef<number | null>(null)
  const release = () => {
    pressed.current = null
  }
  return (
    <button
      type="button"
      className="topos-writing-length-handle"
      aria-label={label}
      style={{ left, top }}
      onPointerDown={(event: PointerEvent<HTMLButtonElement>) => {
        event.preventDefault()
        event.currentTarget.setPointerCapture(event.pointerId)
        pressed.current = event.clientY
      }}
      onPointerMove={(event) => {
        if (pressed.current === null || Math.abs(event.clientY - pressed.current) < DRAG_STARTS) return
        const from = pressed.current
        release()
        event.currentTarget.releasePointerCapture(event.pointerId)
        start(from, event.clientY)
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onMouseDown={(event) => event.preventDefault()}
    />
  )
}
