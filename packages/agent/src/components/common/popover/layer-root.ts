import { layerRoot } from '@topos/ui'
import { createContext, type RefObject, useContext } from 'react'

/**
 * Where a popover opened in a chat is mounted, when that is not for
 * `layerRoot` to say: a chat in a window that closes once the focus leaves
 * it keeps its popovers in itself.
 */
export const LayerRootContext = createContext<HTMLElement | null>(null)

export function useLayerRoot(anchor: RefObject<Element | null>): HTMLElement | undefined {
  const own = useContext(LayerRootContext)
  return own ?? (anchor.current ? layerRoot(anchor.current) : undefined)
}
