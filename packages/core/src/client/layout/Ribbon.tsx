import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import type { Context } from '@topos/cordis'
import { IconButton, useFlip } from '@topos/ui'
import { hotkeyLabel } from '../hotkeys.ts'
import { arrange, mergeOrder, readRibbon, RIBBON_CONFIG } from '../ribbon.ts'
import { useObservable, useT } from '../ui/hooks.ts'

const DRAG_FROM = 4

/**
 * The strip along the window's left edge: the actions that ask for a place on
 * it, in the person's order, and the settings at its foot. It stays when the
 * left dock is hidden.
 */
export function Ribbon({ ctx }: { ctx: Context }) {
  const t = useT(ctx)
  const config = readRibbon(useObservable(ctx.config.values(RIBBON_CONFIG)))
  const overrides = useObservable(ctx.actions.overrides)
  const offered = useObservable(ctx.actions.list).filter((action) => action.ribbon && action.icon && !action.patterns)
  const all = arrange(
    offered.map((action) => action.id),
    config.order,
  )
  const [held, setHeld] = useState<{ id: string; order: string[] } | null>(null)
  const shown = held?.order ?? all.filter((id) => !config.hidden.includes(id))
  const list = useRef<HTMLDivElement>(null)
  useFlip(list, { watch: shown.join() })
  // the click that ends a drag does not run the action
  const dragged = useRef(false)
  const stop = useRef<(() => void) | undefined>(undefined)
  useEffect(() => () => stop.current?.(), [])

  const save = (patch: Record<string, unknown>) => void ctx.config.update(RIBBON_CONFIG, patch)

  const press = (event: ReactPointerEvent, id: string) => {
    if (event.button !== 0) return
    const start = event.clientY
    let order = shown
    const move = (at: PointerEvent) => {
      if (!dragged.current && Math.abs(at.clientY - start) < DRAG_FROM) return
      dragged.current = true
      const box = list.current!.getBoundingClientRect()
      const index = Math.max(0, Math.min(order.length - 1, Math.floor(((at.clientY - box.top) / box.height) * order.length)))
      if (order[index] !== id) {
        order = order.filter((other) => other !== id)
        order.splice(index, 0, id)
      }
      setHeld({ id, order })
    }
    const end = (at: PointerEvent) => {
      stop.current?.()
      if (dragged.current && at.type === 'pointerup') save({ order: mergeOrder(config.order, order) })
      setHeld(null)
      setTimeout(() => (dragged.current = false))
    }
    stop.current = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
      stop.current = undefined
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
  }

  const showMenu = (at: { x: number; y: number }) =>
    ctx.actions.showEntries(
      t('core.ribbon.title'),
      [
        ...all.map((id) => {
          const off = config.hidden.includes(id)
          return {
            id,
            label: ctx.actions.get(id)!.title({ targets: [] }),
            icon: off ? undefined : ('check' as const),
            run: () => save({ hidden: off ? config.hidden.filter((other) => other !== id) : [...config.hidden, id] }),
          }
        }),
        ...(all.length > 0 ? [{ kind: 'separator' as const }] : []),
        { id: 'hide', label: t('core.ribbon.hide'), run: () => save({ shown: false }) },
      ],
      at,
    )

  const button = (id: string) => {
    const action = ctx.actions.get(id)
    if (!action?.icon) return null
    const hotkey = overrides[id] === null ? undefined : ctx.actions.hotkeyOf(action)
    return (
      <IconButton
        icon={action.icon}
        size="sm"
        tooltip="right"
        label={action.title({ targets: [] })}
        hint={hotkey ? hotkeyLabel(hotkey) : undefined}
        onClick={() => {
          if (!dragged.current) ctx.actions.run(id)
        }}
      />
    )
  }

  return (
    <nav
      className="topos-ribbon"
      aria-label={t('core.ribbon.title')}
      onContextMenu={(event) => {
        event.preventDefault()
        showMenu({ x: event.clientX, y: event.clientY })
      }}
    >
      <div ref={list} className="topos-ribbon-actions">
        {shown.map((id) => (
          <div
            key={id}
            className="topos-ribbon-item"
            data-action={id}
            data-flip={id}
            data-held={held?.id === id || undefined}
            onPointerDown={(event) => press(event, id)}
          >
            {button(id)}
          </div>
        ))}
      </div>
      <div className="topos-settings-button">{button('app.settings')}</div>
    </nav>
  )
}
