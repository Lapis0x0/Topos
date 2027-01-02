import { autoUpdate, computePosition, flip, offset, shift, size, type OffsetOptions, type Placement } from '@floating-ui/dom'
import { useLayoutEffect, useRef, useSyncExternalStore, type MouseEvent, type RefObject, type SyntheticEvent } from 'react'

/**
 * Where things that open over the page go, and how they stay with what opened
 * them. Dialogs and layers all sit in the browser's top layer, where the one
 * opened last is in front and nothing clips them, so none of them has a
 * z-index.
 */

/** What a layer opens at: an element, or a point in one. A mouse event is such a point. */
export type Anchor = Element | { target: EventTarget | null; clientX: number; clientY: number }

const isPoint = (anchor: Anchor) => 'clientX' in anchor

const elementOf = (anchor: Anchor): Element =>
  isPoint(anchor) ? (anchor.target instanceof Element ? anchor.target : document.body) : anchor

/**
 * What a layer opened at `anchor` must be mounted in: the open dialog around
 * it, or the page. Everything outside an open modal dialog is inert.
 */
export function layerRoot(anchor: Anchor): HTMLElement {
  const element = elementOf(anchor)
  return element.closest<HTMLElement>('dialog[open]') ?? element.ownerDocument.body
}

/** Put a mounted element in front of everything open. Also a `ref`, for what places itself. */
export function enterTopLayer(node: HTMLElement | null): void {
  if (!node) return
  node.popover = 'manual'
  node.showPopover()
}

/** How close to the window's edges a layer comes. */
const MARGIN = 8

/** The box of `anchor` now, or null while it is not on the page. */
function boxOf(anchor: Anchor): () => DOMRect | null {
  const element = elementOf(anchor)
  const box = () => {
    const rect = element.getBoundingClientRect()
    return element.isConnected && (rect.width > 0 || rect.height > 0) ? rect : null
  }
  if (!isPoint(anchor)) return box
  const first = box()
  const x = anchor.clientX - (first?.left ?? 0)
  const y = anchor.clientY - (first?.top ?? 0)
  return () => {
    const now = first ? box() : new DOMRect()
    return now && new DOMRect(now.left + x, now.top + y)
  }
}

/**
 * Show the element in `ref` in front of everything and keep it at `anchor`
 * through scrolling, zooming and resizing. At an element it turns to the other
 * side when there is no room; at a point it only moves as far as it must to
 * stay in the window. Mount it in `layerRoot(anchor)`. Its stylesheet may
 * size it by `--topos-anchor-width` and by `--topos-available-height`, the
 * room on its side; one that gets smaller that way does not turn.
 */
export function useLayer(
  ref: RefObject<HTMLElement | null>,
  anchor: Anchor,
  placement: Placement = 'bottom-start',
  distance: OffsetOptions = 0,
): void {
  const latest = useRef(distance)
  useLayoutEffect(() => {
    latest.current = distance
  })
  useLayoutEffect(() => {
    const layer = ref.current!
    enterTopLayer(layer)
    const box = boxOf(anchor)
    // an anchor that goes away leaves the layer where it is
    let last = box() ?? new DOMRect()
    const reference = { contextElement: elementOf(anchor), getBoundingClientRect: () => (last = box() ?? last) }
    const place = () => {
      const middleware = [
        offset(latest.current),
        size({
          padding: MARGIN,
          apply({ rects, availableHeight }) {
            layer.style.setProperty('--topos-anchor-width', `${rects.reference.width}px`)
            layer.style.setProperty('--topos-available-height', `${Math.max(0, availableHeight)}px`)
          },
        }),
        !isPoint(anchor) && flip({ padding: MARGIN, crossAxis: false }),
        shift({ padding: MARGIN, crossAxis: true }),
      ]
      void computePosition(reference, layer, { strategy: 'fixed', placement, middleware }).then(({ x, y }) => {
        layer.style.left = `${x}px`
        layer.style.top = `${y}px`
      })
    }
    // by the frame: a whiteboard moves its cards without a scroll or a resize
    return autoUpdate(reference, layer, place, { animationFrame: true })
  }, [ref, anchor, placement])
}

let modals: readonly HTMLDialogElement[] = []
const watchers = new Set<() => void>()
const setModals = (next: readonly HTMLDialogElement[]) => {
  modals = next
  watchers.forEach((watch) => watch())
}
const watchModals = (watch: () => void) => {
  watchers.add(watch)
  return () => void watchers.delete(watch)
}

/** The modal dialog in front. */
export const topModal = (): HTMLDialogElement | null => modals.at(-1) ?? null

/** `topModal`, for what belongs to no element but must stay usable while one is open. */
export const useTopModal = () => useSyncExternalStore(watchModals, topModal)

/** A menu or the like open in `dialog`, which a press outside closes first. */
const holdsLayer = (dialog: HTMLElement) =>
  [...dialog.querySelectorAll('[popover]:popover-open')].some(
    (layer) => !layer.matches('[role="tooltip"], [role="status"], [data-exiting]'),
  )

/**
 * Show the `<dialog>` in `ref` as a modal while the component is mounted. Put
 * the returned handlers on it: Escape and a press on the backdrop ask to close
 * it, unless something open in it takes them first.
 */
export function useModal(ref: RefObject<HTMLDialogElement | null>, onClose: () => void) {
  const pressed = useRef(false)
  // a layout effect: closing gives the focus back to where it was only while the dialog is still on the page
  useLayoutEffect(() => {
    const dialog = ref.current!
    // eslint-disable-next-line no-restricted-syntax -- the one place that opens them
    if (!dialog.open) dialog.showModal()
    setModals([...modals, dialog])
    // before the layers in it hear of the press and close
    const press = (event: PointerEvent) => {
      const { left, right, top, bottom } = dialog.getBoundingClientRect()
      const inside = event.clientX >= left && event.clientX <= right && event.clientY >= top && event.clientY <= bottom
      pressed.current = event.target === dialog && !inside && !holdsLayer(dialog)
    }
    document.addEventListener('pointerdown', press, true)
    return () => {
      document.removeEventListener('pointerdown', press, true)
      setModals(modals.filter((other) => other !== dialog))
      dialog.close()
    }
  }, [ref])
  return {
    onCancel: (event: SyntheticEvent) => {
      // React also passes on the Escape of a dialog opened in this one
      if (event.target !== ref.current) return
      event.preventDefault()
      onClose()
    },
    onClick: (event: MouseEvent) => {
      if (event.target === ref.current && pressed.current) onClose()
    },
  }
}
