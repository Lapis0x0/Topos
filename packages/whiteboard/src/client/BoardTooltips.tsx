import { useEffect, useState, type RefObject } from 'react'
import { TOOLTIP_DELAY, TooltipBubble } from '@topos/ui'

/**
 * The names of the board's own buttons, which it makes outside React: a
 * button that shows only an icon says what it is with `aria-label`, and that
 * is shown when the pointer rests on it or a key brings the focus to it.
 */
export function BoardTooltips({ board }: { board: RefObject<HTMLElement | null> }) {
  const [shown, setShown] = useState<{ label: string; button: Element } | null>(null)

  useEffect(() => {
    const root = board.current
    if (!root) return
    let over: Element | null = null
    let timer: ReturnType<typeof setTimeout> | undefined
    const buttonAt = (target: EventTarget | null) => (target instanceof Element ? target.closest('button[aria-label]') : null)
    const show = (button: Element) => {
      const label = button.getAttribute('aria-label')
      if (!label || !button.isConnected) return
      setShown({ label, button })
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

  return shown && <TooltipBubble label={shown.label} anchor={shown.button} />
}
