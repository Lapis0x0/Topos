import { describe, it, expect } from 'vitest'
import { getInputOverlayReserveHeight } from './inputOverlayReserve.ts'

type StyleInput = {
  display?: string
  visibility?: string
}

const makeStyle = ({ display = 'block', visibility = 'visible' }: StyleInput = {}) =>
  ({
    display,
    visibility,
  }) as CSSStyleDeclaration

const makeOverlay = ({ height, childStyles }: { height: number; childStyles: StyleInput[] }) => {
  const styles = new Map<object, CSSStyleDeclaration>()
  const ownerDocument = {
    defaultView: {
      getComputedStyle: (element: object) => styles.get(element) ?? makeStyle(),
    },
  }
  const children = childStyles.map((style) => {
    const child = { ownerDocument }
    styles.set(child, makeStyle(style))
    return child
  })
  const overlay = {
    ownerDocument,
    children,
    offsetHeight: height,
  }
  styles.set(overlay, makeStyle())

  return overlay as unknown as HTMLElement
}

describe('input overlay reserve height', () => {
  it('does not reserve space for an empty overlay', () => {
    const overlay = makeOverlay({
      height: 180,
      childStyles: [],
    })

    expect(getInputOverlayReserveHeight(overlay)).toBe(0)
  })

  it('does not reserve space when all overlay children are hidden', () => {
    const overlay = makeOverlay({
      height: 180,
      childStyles: [{ display: 'none' }, { visibility: 'hidden' }],
    })

    expect(getInputOverlayReserveHeight(overlay)).toBe(0)
  })

  it('reserves measured height plus the overlay gap', () => {
    const overlay = makeOverlay({
      height: 42,
      childStyles: [{}],
    })

    expect(getInputOverlayReserveHeight(overlay)).toBe(44)
  })
})
