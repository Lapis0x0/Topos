/** 浮层下缘到输入框的距离 */
const OVERLAY_GAP_PX = 2

const getElementStyle = (element: Element): CSSStyleDeclaration | null => {
  const ownerWindow = element.ownerDocument?.defaultView
  if (typeof ownerWindow?.getComputedStyle === 'function') {
    return ownerWindow.getComputedStyle(element)
  }
  if (typeof getComputedStyle === 'function') {
    return getComputedStyle(element)
  }
  return null
}

export const hasRenderableOverlayChildren = (element: HTMLElement): boolean => {
  return Array.from(element.children).some((child) => {
    const style = getElementStyle(child)
    return style?.display !== 'none' && style?.visibility !== 'hidden'
  })
}

export const getInputOverlayReserveHeight = (element: HTMLElement): number => {
  if (!hasRenderableOverlayChildren(element)) {
    return 0
  }

  const height = element.offsetHeight
  if (height <= 0) {
    return 0
  }

  return Math.ceil(height + OVERLAY_GAP_PX)
}
