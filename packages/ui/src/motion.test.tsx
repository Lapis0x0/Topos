// @vitest-environment happy-dom
import { act, useRef, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { motion, springAt, useExitAnimation, useFlip } from './motion.ts'

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const TOKENS: Record<string, string> = {
  '--topos-duration-pop-in': '150ms',
  '--topos-duration-pop-out': '100ms',
  '--topos-duration-enter': '220ms',
  '--topos-duration-exit': '160ms',
  '--topos-ease-out': 'cubic-bezier(0.22, 1, 0.36, 1)',
  '--topos-ease-in': 'cubic-bezier(0.4, 0, 1, 1)',
  '--topos-spring-pop': '32',
  '--topos-spring-panel': '24',
  '--topos-motion-rise': '4px',
  '--topos-motion-scale': '0.97',
}

interface Played {
  node: HTMLElement
  frames: Keyframe[]
  options: KeyframeAnimationOptions
}
let played: Played[] = []
/** Whether animations are still running when the test goes on. */
let running = false
let root: Root | undefined
let host: HTMLElement | undefined

beforeEach(() => {
  for (const [name, value] of Object.entries(TOKENS)) document.documentElement.style.setProperty(name, value)
  played = []
  running = false
  // happy-dom has no Web Animations; record what would play, finished at once
  HTMLElement.prototype.animate = function (this: HTMLElement, frames: Keyframe[], options: KeyframeAnimationOptions) {
    played.push({ node: this, frames, options })
    return { finished: running ? new Promise(() => {}) : Promise.resolve(), cancel() {} } as unknown as Animation
  } as HTMLElement['animate']
  vi.spyOn(performance, 'now').mockReturnValue(0)
})

afterEach(() => {
  act(() => root?.unmount())
  host?.remove()
  root = host = undefined
  vi.restoreAllMocks()
  for (const name of Object.keys(TOKENS)) document.documentElement.style.removeProperty(name)
})

function render(element: ReactElement) {
  host ??= document.createElement('div')
  document.body.append(host)
  root ??= createRoot(host)
  act(() => root!.render(element))
}

describe('motion', () => {
  it('reads the tokens for each size', () => {
    expect(motion('pop')).toMatchObject({ enter: 150, exit: 100, omega: 32, rise: 4, scale: 0.97 })
    expect(motion('panel')).toMatchObject({ enter: 220, exit: 160, easeIn: 'cubic-bezier(0.4, 0, 1, 1)' })
  })
})

function Box({ size }: { size: 'pop' | 'panel' }) {
  const ref = useRef<HTMLDivElement>(null)
  useExitAnimation(ref, { size })
  return (
    <div ref={ref} id="box" className="topos-box">
      inside
    </div>
  )
}

describe('useExitAnimation', () => {
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      left: 10,
      top: 20,
      width: 100,
      height: 40,
      right: 110,
      bottom: 60,
      x: 10,
      y: 20,
      toJSON() {},
    } as DOMRect)
  })

  it('leaves a copy that fades out where the element was, then removes it', async () => {
    render(<Box size="pop" />)
    vi.spyOn(performance, 'now').mockReturnValue(1000)
    render(<></>)
    const exit = played.find((p) => p.node.classList.contains('topos-box'))
    expect(exit).toBeDefined()
    expect(exit!.node.getAttribute('aria-hidden')).toBe('true')
    expect(exit!.node.hasAttribute('data-exiting')).toBe(true)
    expect(exit!.node.id).toBe('')
    // pop-sized: only fades, over the pop-out duration with the exit curve
    expect(exit!.frames[1]).toEqual({ opacity: 0 })
    expect(exit!.options).toMatchObject({ duration: 100, easing: 'cubic-bezier(0.4, 0, 1, 1)' })
    await Promise.resolve()
    await Promise.resolve()
    expect(document.querySelector('.topos-box')).toBeNull()
  })

  it('makes panels sink as they fade', () => {
    render(<Box size="panel" />)
    vi.spyOn(performance, 'now').mockReturnValue(1000)
    render(<></>)
    const exit = played.find((p) => p.node.classList.contains('topos-box'))!
    expect(exit.frames[1]).toEqual({ opacity: 0, transform: 'translateY(4px) scale(0.97)' })
    expect(exit.options.duration).toBe(160)
  })

  it('plays nothing for an unmount right after mounting (strict mode)', () => {
    render(<Box size="pop" />)
    render(<></>)
    expect(played).toEqual([])
  })
})

function List({ items }: { items: string[] }) {
  const ref = useRef<HTMLUListElement>(null)
  useFlip(ref)
  return (
    <ul ref={ref}>
      {items.map((item) => (
        <li key={item} data-flip={item}>
          {item}
        </li>
      ))}
    </ul>
  )
}

describe('springAt', () => {
  it('comes to rest without overshooting', () => {
    for (let t = 0; t < 1; t += 0.01) expect(springAt({ offset: 100, velocity: 0 }, 24, t).offset).toBeGreaterThanOrEqual(0)
    expect(springAt({ offset: 100, velocity: 0 }, 24, 0.28).offset).toBeLessThan(1)
  })

  it('is the same spring whether watched in one step or two', () => {
    const start = { offset: 100, velocity: -300 }
    const once = springAt(start, 24, 0.1)
    const twice = springAt(springAt(start, 24, 0.04), 24, 0.06)
    expect(twice.offset).toBeCloseTo(once.offset, 6)
    expect(twice.velocity).toBeCloseTo(once.velocity, 6)
  })
})

describe('useFlip', () => {
  // happy-dom does no layout: give each row a box by its index, and the list a box filling the window
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const index = this.parentElement ? [...this.parentElement.children].indexOf(this) : 0
      const row = this.tagName === 'LI'
      const top = row ? index * 28 : 0
      const height = row ? 28 : innerHeight
      return { left: 0, top, width: 100, height, right: 100, bottom: top + height, x: 0, y: top, toJSON() {} } as DOMRect
    })
  })

  it('does nothing on the first render', () => {
    render(<List items={['a', 'b']} />)
    expect(played).toEqual([])
  })

  it('fades a new item in and slides the ones it pushed down', () => {
    render(<List items={['a', 'b']} />)
    render(<List items={['new', 'a', 'b']} />)
    const added = played.find((p) => p.node.dataset.flip === 'new')!
    expect(added.frames[0]).toEqual({ opacity: 0, transform: 'translateY(-4px)' })
    expect(added.options.duration).toBe(150)
    const moved = played.find((p) => p.node.dataset.flip === 'a')!
    expect(moved.frames[0]).toEqual({ transform: 'translate(0px, -28px)' })
    expect(moved.frames.at(-1)).toEqual({ transform: 'none' })
  })

  it('fades a removed item out where it was', () => {
    render(<List items={['a', 'b', 'c']} />)
    render(<List items={['a', 'c']} />)
    const gone = played.find((p) => p.node.textContent === 'b')!
    expect(gone.frames[1]).toEqual({ opacity: 0 })
    expect(gone.node.hasAttribute('data-flip')).toBe(false)
    expect(played.find((p) => p.node.dataset.flip === 'c')?.frames[0]).toEqual({ transform: 'translate(0px, 28px)' })
  })

  it('goes on from its place and speed when moved again halfway', () => {
    running = true
    render(<List items={['a', 'b']} />)
    render(<List items={['b', 'a']} />)
    // 40 ms later b, on its way up from the second row, is sent back down
    const halfway = springAt({ offset: 28, velocity: 0 }, 32, 0.04)
    vi.spyOn(performance, 'now').mockReturnValue(40)
    const layout = vi.mocked(HTMLElement.prototype.getBoundingClientRect).getMockImplementation()!
    let first = true
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const rect = layout.call(this)
      // only the measure before the change sees the slide
      if (this.dataset.flip !== 'b' || !first) return rect
      first = false
      return { ...rect, top: rect.top + halfway.offset } as DOMRect
    })
    played = []
    render(<List items={['a', 'b']} />)
    const back = played.find((p) => p.node.dataset.flip === 'b')!
    const y = (frame: Keyframe) => Number(/, (-?[\d.]+)px/.exec(String(frame.transform))?.[1] ?? 0)
    expect(y(back.frames[0]!)).toBeCloseTo(halfway.offset - 28, 1)
    // still moving up at first: it slows down before it turns
    expect(halfway.velocity).toBeLessThan(0)
    expect(y(back.frames[1]!)).toBeLessThan(y(back.frames[0]!) + 1)
  })

  it('does not slide under reduced motion, where the rise token is 0', () => {
    document.documentElement.style.setProperty('--topos-motion-rise', '0px')
    render(<List items={['a', 'b']} />)
    render(<List items={['b', 'a']} />)
    expect(played.filter((p) => String(p.frames[0].transform).startsWith('translate('))).toEqual([])
  })

  it('slides a panel in from its edge and back out to it', () => {
    function Docks({ open }: { open: boolean }) {
      const ref = useRef<HTMLDivElement>(null)
      useFlip(ref, { size: 'panel' })
      return <div ref={ref}>{open ? <aside data-flip="dock" data-flip-from="left" /> : <span data-flip="rail" />}</div>
    }
    render(<Docks open={false} />)
    render(<Docks open />)
    expect(played.find((p) => p.node.tagName === 'ASIDE')?.frames[0]).toEqual({ opacity: 0, transform: 'translateX(-24px)' })
    played = []
    render(<Docks open={false} />)
    const out = played.find((p) => p.node.tagName === 'ASIDE')!
    expect(out.frames[1]).toEqual({ opacity: 0, transform: 'translateX(-24px)' })
    expect(out.options).toMatchObject({ duration: 160, easing: 'cubic-bezier(0.4, 0, 1, 1)' })
  })

  it('moves only the outermost of nested items that moved together', () => {
    function Nested({ shift }: { shift: boolean }) {
      const ref = useRef<HTMLDivElement>(null)
      useFlip(ref, { size: 'panel' })
      return (
        <div ref={ref}>
          {shift && <i data-flip="pad" />}
          <section data-flip="outer">
            <b data-flip="inner" />
          </section>
        </div>
      )
    }
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const pushed = this.closest('div')?.querySelector('i') ? 40 : 0
      const left = this.tagName === 'DIV' || this.tagName === 'I' ? 0 : pushed
      return { left, top: 0, width: 10, height: 10, right: left + 10, bottom: 10, x: left, y: 0, toJSON() {} } as DOMRect
    })
    render(<Nested shift={false} />)
    render(<Nested shift />)
    const moved = played.filter((p) => String(p.frames[0].transform).startsWith('translate(')).map((p) => p.node.tagName)
    expect(moved).toEqual(['SECTION'])
  })

  it('leaves the items of a nested list to that list', () => {
    function Outer({ items }: { items: string[] }) {
      const ref = useRef<HTMLDivElement>(null)
      useFlip(ref)
      return (
        <div ref={ref}>
          <List items={items} />
        </div>
      )
    }
    render(<Outer items={['a', 'b']} />)
    render(<Outer items={['new', 'a', 'b']} />)
    expect(played.filter((p) => p.node.dataset.flip === 'new')).toHaveLength(1)
  })

  it('does not count a nested list long enough to stop it toward the outer list', () => {
    const long = Array.from({ length: 6000 }, (_, index) => `row-${index}`)
    function Outer({ open }: { open: boolean }) {
      const ref = useRef<HTMLDivElement>(null)
      useFlip(ref, { size: 'panel' })
      return (
        <div ref={ref}>
          {open && <aside data-flip="dock" data-flip-from="left" />}
          <section data-flip="center">
            <List items={long} />
          </section>
        </div>
      )
    }
    render(<Outer open={false} />)
    render(<Outer open />)
    expect(played.filter((p) => p.node.tagName === 'ASIDE')).toHaveLength(1)
  })

  it('animates only the rows in view of a long list', () => {
    const rows = Array.from({ length: 400 }, (_, index) => `row-${index}`)
    render(<List items={rows} />)
    render(<List items={['new', ...rows]} />)
    const inView = Math.ceil(innerHeight / 28)
    expect(played.length).toBeGreaterThan(inView - 2)
    expect(played.length).toBeLessThanOrEqual(inView + 1)
  })
})
