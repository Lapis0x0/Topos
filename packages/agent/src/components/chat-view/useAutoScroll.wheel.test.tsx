// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useAutoScroll } from './useAutoScroll.ts'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const metrics = (element: HTMLElement, scrollHeight: number, clientHeight: number) =>
  Object.defineProperties(element, { scrollHeight: { value: scrollHeight }, clientHeight: { value: clientHeight } })

let root: Root
let list: HTMLElement
let inner: HTMLElement
let shown: HTMLElement

function List({ container }: { container: { current: HTMLElement } }) {
  const { isAutoFollowEnabled } = useAutoScroll({ scrollContainerRef: container, followKey: 'a' })
  return isAutoFollowEnabled ? 'following' : 'left'
}

beforeEach(() => {
  vi.useFakeTimers()
  list = metrics(document.body.appendChild(document.createElement('div')), 1400, 400)
  inner = metrics(list.appendChild(document.createElement('pre')), 300, 100)
  inner.style.overflowY = 'auto'
  list.scrollTop = 1000
  shown = document.createElement('div')
  root = createRoot(shown)
  const container = { current: list }
  act(() => root.render(<List container={container} />))
})
afterEach(() => {
  act(() => root.unmount())
  list.remove()
  vi.useRealTimers()
})

const wheel = (target: HTMLElement, deltaY: number) =>
  act(() => void target.dispatchEvent(new WheelEvent('wheel', { deltaY, bubbles: true })))
const later = () => act(() => vi.advanceTimersByTime(200))

it('makes up for a wheel the browser lost to a write of its own, as often as it was turned', () => {
  wheel(list, -100)
  expect(shown.textContent).toBe('left')
  wheel(list, -50)
  later()
  expect(list.scrollTop).toBe(850)
})

it('leaves the place alone where the browser scrolled by itself', () => {
  wheel(list, -100)
  list.scrollTop = 960
  later()
  expect(list.scrollTop).toBe(960)
})

it('goes on following while something inside the list is scrolled', () => {
  inner.scrollTop = 50
  wheel(inner, -100)
  later()
  expect(shown.textContent).toBe('following')
  expect(list.scrollTop).toBe(1000)
})
