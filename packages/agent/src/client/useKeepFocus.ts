import { useEffect } from 'react'

/**
 * Keep the focus in `element` when what has it there is taken away, as a
 * button is once it was pressed. The browser tells this as the focus going
 * nowhere, for which whatever `element` is in would think it was left.
 * Pressing somewhere else, and leaving the window, stay what they are.
 */
export function useKeepFocus(element: HTMLElement | null): void {
  useEffect(() => {
    if (!element) return
    const document = element.ownerDocument
    let pressedElsewhere = false
    const onMouseDown = ({ target }: MouseEvent) => {
      pressedElsewhere = !element.contains(target as Node)
      // the focus moves before the next task
      if (pressedElsewhere) setTimeout(() => (pressedElsewhere = false))
    }
    const onFocusOut = (event: FocusEvent) => {
      if (event.relatedTarget || pressedElsewhere || !document.hasFocus()) return
      event.stopPropagation()
      queueMicrotask(() => {
        if (element.isConnected && document.activeElement === document.body) element.focus({ preventScroll: true })
      })
    }
    document.addEventListener('mousedown', onMouseDown, true)
    element.addEventListener('focusout', onFocusOut)
    return () => {
      document.removeEventListener('mousedown', onMouseDown, true)
      element.removeEventListener('focusout', onFocusOut)
    }
  }, [element])
}
