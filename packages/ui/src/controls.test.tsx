// @vitest-environment happy-dom
import { act, useState, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Menu, Row, Section, SegmentedControl, Switch, TextField, Tooltip, TOOLTIP_DELAY, type MenuEntry } from './index.ts'

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

let root: Root | undefined
let host: HTMLElement | undefined

function render(element: ReactElement): HTMLElement {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  act(() => root!.render(element))
  return host
}

afterEach(() => {
  act(() => root?.unmount())
  host?.remove()
  root = undefined
  host = undefined
  vi.useRealTimers()
})

const key = (target: Element, name: string) =>
  act(() => {
    target.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true }))
  })
const click = (target: Element) => act(() => (target as HTMLElement).click())
const focused = () => (document.activeElement as HTMLElement | null)?.textContent

describe('Menu', () => {
  const setup = () => {
    const ran: string[] = []
    const onClose = vi.fn(() => ran.push('close'))
    const run = (id: string) => () => ran.push(id)
    const entries: MenuEntry[] = [
      { id: 'open', label: 'Open', run: run('open') },
      { id: 'split', label: 'Split', run: run('split') },
      { kind: 'separator' },
      { id: 'export', label: 'Export', disabled: true, run: run('export') },
      { id: 'delete', label: 'Delete', danger: true, run: run('delete') },
    ]
    render(<Menu label="Note" entries={entries} at={{ target: null, clientX: 10, clientY: 10 }} onClose={onClose} />)
    const menu = document.querySelector('[role="menu"]')!
    return { ran, onClose, menu }
  }

  it('focuses the first item and moves with the arrows, skipping disabled items', () => {
    const { menu } = setup()
    expect(focused()).toBe('Open')
    key(menu, 'ArrowDown')
    expect(focused()).toBe('Split')
    key(menu, 'ArrowDown')
    expect(focused()).toBe('Delete')
    key(menu, 'ArrowDown')
    expect(focused()).toBe('Open')
    key(menu, 'ArrowUp')
    expect(focused()).toBe('Delete')
    key(menu, 'Home')
    expect(focused()).toBe('Open')
    key(menu, 'End')
    expect(focused()).toBe('Delete')
  })

  it('jumps to the next item starting with a typed letter', () => {
    const { menu } = setup()
    key(menu, 's')
    expect(focused()).toBe('Split')
    key(menu, 'd')
    expect(focused()).toBe('Delete')
  })

  it('closes before running the chosen item', () => {
    const { menu, ran } = setup()
    key(menu, 'ArrowDown')
    key(menu, 'Enter')
    expect(ran).toEqual(['close', 'split'])
  })

  it('does not run a disabled item', () => {
    const { ran } = setup()
    click([...document.querySelectorAll('[role="menuitem"]')].find((item) => item.textContent === 'Export')!)
    expect(ran).toEqual([])
  })

  it('closes on Escape and on a pointer press outside', () => {
    const { menu, onClose } = setup()
    key(menu, 'Escape')
    expect(onClose).toHaveBeenCalledTimes(1)
    act(() => {
      document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    })
    expect(onClose).toHaveBeenCalledTimes(2)
  })

  it('gives the focus back when closed from the keyboard, and leaves it to a press outside', () => {
    function Opener() {
      const [at, setAt] = useState<Element | null>(null)
      return (
        <>
          <button type="button" onClick={(event) => setAt(event.currentTarget)}>
            More
          </button>
          {at && <Menu label="Note" entries={[{ id: 'open', label: 'Open', run() {} }]} at={at} onClose={() => setAt(null)} />}
        </>
      )
    }
    const button = render(<Opener />).querySelector('button')!
    button.focus()
    click(button)
    expect(focused()).toBe('Open')
    key(document.activeElement!, 'Escape')
    expect(document.querySelector('[role="menu"]')).toBeNull()
    expect(document.activeElement).toBe(button)
    click(button)
    act(() => {
      document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    })
    expect(document.querySelector('[role="menu"]')).toBeNull()
    expect(document.activeElement).toBe(document.body)
  })

  it('asks once more in place before running an item with a confirmation', () => {
    const ran: string[] = []
    let closed = 0
    const entries: MenuEntry[] = [
      { id: 'reveal', label: 'Show in Finder', run: () => ran.push('reveal') },
      { id: 'delete', label: 'Delete vault', danger: true, confirm: 'Confirm delete', run: () => ran.push('delete') },
    ]
    const host = render(<Menu label="Vault" entries={entries} at={{ target: null, clientX: 0, clientY: 0 }} onClose={() => closed++} />)
    const item = () => document.querySelector<HTMLElement>('[data-id="delete"]')!
    click(item())
    expect(ran).toEqual([])
    expect(closed).toBe(0)
    expect(item().textContent).toBe('Confirm delete')
    expect(item().hasAttribute('data-confirming')).toBe(true)
    // Escape takes the confirmation back without closing
    key(item(), 'Escape')
    expect(item().textContent).toBe('Delete vault')
    expect(closed).toBe(0)
    click(item())
    click(item())
    expect(ran).toEqual(['delete'])
    expect(closed).toBe(1)
    void host
  })
})
describe('SegmentedControl', () => {
  it('is a radio group whose arrows move the choice and wrap', () => {
    const onChange = vi.fn()
    const options = [
      { value: 'live', label: 'Live' },
      { value: 'source', label: 'Source' },
      { value: 'read', label: 'Read' },
    ] as const
    const el = render(<SegmentedControl label="Mode" options={options} value="read" onChange={onChange} />)
    const radios = el.querySelectorAll('[role="radio"]')
    expect([...radios].map((radio) => radio.getAttribute('aria-checked'))).toEqual(['false', 'false', 'true'])
    expect([...radios].map((radio) => radio.getAttribute('tabindex'))).toEqual(['-1', '-1', '0'])
    key(radios[2], 'ArrowRight')
    expect(onChange).toHaveBeenLastCalledWith('live')
    key(radios[2], 'ArrowLeft')
    expect(onChange).toHaveBeenLastCalledWith('source')
  })
})

describe('Switch', () => {
  it('reports its state and flips it on click', () => {
    const onChange = vi.fn()
    const el = render(<Switch label="Readable width" checked onChange={onChange} />)
    const control = el.querySelector('[role="switch"]')!
    expect(control.getAttribute('aria-checked')).toBe('true')
    expect(control.getAttribute('aria-label')).toBe('Readable width')
    click(control)
    expect(onChange).toHaveBeenCalledWith(false)
  })
})

describe('TextField', () => {
  it('ties the error to the input and marks it invalid', () => {
    const el = render(<TextField label="Move to" value="a" onChange={() => {}} error="Taken" />)
    const input = el.querySelector('input')!
    expect(input.getAttribute('aria-invalid')).toBe('true')
    expect(el.querySelector(`#${CSS.escape(input.getAttribute('aria-describedby')!)}`)?.textContent).toBe('Taken')
    expect(el.querySelector('label')?.getAttribute('for')).toBe(input.id)
  })
})

describe('Row', () => {
  it('exposes its states as data attributes for styling', () => {
    const el = render(<Row title="Note" current selected dropTarget unresolved dragging />)
    const row = el.querySelector('.topos-row') as HTMLElement
    expect(row.dataset).toMatchObject({ current: 'true', selected: 'true', dropTarget: 'true', unresolved: 'true', dragging: 'true' })
  })

  it('toggles its checkbox without activating the row', () => {
    const onToggle = vi.fn()
    const onClick = vi.fn()
    const el = render(<Row title="Task" onClick={onClick} leading={{ kind: 'checkbox', checked: false, label: 'Done', onToggle }} />)
    click(el.querySelector('input[type="checkbox"]')!)
    expect(onToggle).toHaveBeenCalledWith(true)
    expect(onClick).not.toHaveBeenCalled()
  })

  it('shows the reason in place of the trailing part when it fails', () => {
    const el = render(<Row title="Note" trailing={{ kind: 'text', text: 'Folder' }} error="Cannot read" />)
    expect(el.querySelector('.topos-row-trailing')?.textContent).toBe('Cannot read')
    expect(el.querySelector('.topos-row')?.hasAttribute('data-error')).toBe(true)
  })

  it('commits a rename on Enter and cancels it on Escape', () => {
    const onCommit = vi.fn()
    const onCancel = vi.fn()
    const el = render(<Row title="note.md" editing={{ label: 'Name', onCommit, onCancel }} />)
    const input = el.querySelector('input') as HTMLInputElement
    expect(document.activeElement).toBe(input)
    expect([input.selectionStart, input.selectionEnd]).toEqual([0, 4])
    key(input, 'Enter')
    expect(onCommit).toHaveBeenCalledWith('note.md')
    key(input, 'Escape')
    expect(onCancel).toHaveBeenCalledTimes(1)
  })
})

describe('Section', () => {
  it('folds its body from the heading', () => {
    const el = render(
      <Section title="Links" count={3}>
        <span>body</span>
      </Section>,
    )
    const heading = el.querySelector('button')!
    const body = el.querySelector('.topos-section-body') as HTMLElement
    expect(heading.getAttribute('aria-expanded')).toBe('true')
    expect(body.hidden).toBe(false)
    click(heading)
    expect(heading.getAttribute('aria-expanded')).toBe('false')
    expect(body.hidden).toBe(true)
  })
})

describe('Tooltip', () => {
  it('appears after the pointer rests and goes when it leaves', () => {
    vi.useFakeTimers()
    const el = render(
      <Tooltip label="New note" hint="⌘N">
        <button type="button">+</button>
      </Tooltip>,
    )
    const anchor = el.querySelector('.topos-tooltip-anchor')!
    act(() => {
      anchor.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }))
      anchor.dispatchEvent(new PointerEvent('pointerenter'))
    })
    expect(document.querySelector('[role="tooltip"]')).toBeNull()
    act(() => vi.advanceTimersByTime(TOOLTIP_DELAY))
    expect(document.querySelector('[role="tooltip"]')?.textContent).toBe('New note⌘N')
    act(() => {
      anchor.dispatchEvent(new PointerEvent('pointerout', { bubbles: true }))
      anchor.dispatchEvent(new PointerEvent('pointerleave'))
    })
    expect(document.querySelector('[role="tooltip"]')).toBeNull()
  })
})
