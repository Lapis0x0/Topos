import { useEffect, useState, type RefObject } from 'react'
import { TOOLTIP_DELAY, TooltipBubble } from '@topos/ui'

/**
 * The names of the board's own buttons, which it makes outside React: a
 * button that shows only an icon says what it is with `aria-label`, and that
 * is shown when the pointer rests on it or a key brings the focus to it.
 */
export function BoardTooltips({ board }: { board: RefObject<HTMLElement | null> }) {
  const [shown, setShown] = useState<{ label: string; at: { x: number; y: number } } | null>(null)

  useEffect(() => {
    const root = board.current
    if (!root) return
    let over: Element | null = null
    let timer: ReturnType<typeof setTimeout> | undefined
    const buttonAt = (target: EventTarget | null) => (target instanceof Element ? target.closest('button[aria-label]') : null)
    const show = (button: Element) => {
      const label = button.getAttribute('aria-label')
      if (!label || !button.isConnected) return
      const box = button.getBoundingClientRect()
      setShown({ label, at: { x: box.left + box.width / 2, y: box.bottom + 6 } })
    }
    const hide = () => {
      clearTimeout(timer)
      setShown(null)
    }
    const onOver = (event: PointerEvent) => {
      const button = buttonAt(event.target)
      if (button === over) return
      over = button
      hide()
      if (button && event.pointerType === 'mouse') timer = setTimeout(() => show(button), TOOLTIP_DELAY)
    }
    const onLeave = () => {
      over = null
      hide()
    }
    const onFocus = (event: FocusEvent) => {
      const button = buttonAt(event.target)
      if (button?.matches(':focus-visible')) show(button)
    }
    const listeners = new AbortController()
    const { signal } = listeners
    root.addEventListener('pointerover', onOver, { signal })
    root.addEventListener('pointerleave', onLeave, { signal })
    root.addEventListener('pointerdown', hide, { signal, capture: true })
    root.addEventListener('wheel', hide, { signal, passive: true })
    root.addEventListener('focusin', onFocus, { signal })
    root.addEventListener('focusout', hide, { signal })
    return () => {
      clearTimeout(timer)
      listeners.abort()
    }
  }, [board])

  // keyed: moving to another button shows another label, not this one sliding over
  return shown && <TooltipBubble key={`${shown.at.x},${shown.at.y}`} label={shown.label} at={shown.at} />
}
