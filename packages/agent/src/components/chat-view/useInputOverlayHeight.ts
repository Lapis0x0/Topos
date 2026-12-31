import { useLayoutEffect, useState } from 'react'

import { getInputOverlayReserveHeight } from './inputOverlayReserve.ts'

/**
 * How much room the overlay above the input box takes. The timeline keeps as
 * much free at its end, so what stands under the last answer can still be
 * reached. Nothing is kept free while the overlay shows nothing.
 */
export function useInputOverlayHeight(): [height: number, ref: (element: HTMLElement | null) => void] {
  const [element, setElement] = useState<HTMLElement | null>(null)
  const [height, setHeight] = useState(0)
  useLayoutEffect(() => {
    if (!element) {
      setHeight(0)
      return
    }
    let frame = 0
    const publish = () => setHeight(getInputOverlayReserveHeight(element))
    const schedule = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(publish)
    }
    publish()
    const resizes = new ResizeObserver(schedule)
    resizes.observe(element)
    const mutations = new MutationObserver(schedule)
    mutations.observe(element, { attributes: true, attributeFilter: ['class', 'hidden', 'style'], childList: true, subtree: true })
    return () => {
      resizes.disconnect()
      mutations.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [element])
  return [height, setElement]
}
