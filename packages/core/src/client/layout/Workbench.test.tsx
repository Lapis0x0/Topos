// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { Context } from '@topos/cordis'
import { MemoryFileSystem } from '../../testing/memory-fs.ts'
import { coreMessages } from '../messages.ts'
import { I18n } from '../i18n.ts'
import { Vault } from '../vault.ts'
import { Config } from '../config.ts'
import { PluginManager } from '../plugins.ts'
import { Workspace } from '../workspace.ts'
import { Addresses } from '../framework/addresses.ts'
import { Decorations } from '../framework/decorations.ts'
import { Views, type PageViewProps } from '../framework/views.ts'
import { Actions } from '../framework/actions.ts'
import { fileAddresses } from '../framework/files.ts'
import { CordisContext, FrameworkContext } from '../ui/hooks.ts'
import { openSearch, SearchView } from '../views/SearchView.tsx'
import { Workbench } from './Workbench.tsx'
import { ModalPage } from './ModalPage.tsx'
import { stacksOf } from './tree.ts'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const cleanups: (() => void)[] = []
afterEach(() => cleanups.splice(0).forEach((cleanup) => cleanup()))

async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0))
}

/** A page view that counts how often it renders, by address. */
function counting() {
  const renders = new Map<string, number>()
  function Counted({ address }: PageViewProps) {
    renders.set(address, (renders.get(address) ?? 0) + 1)
    return <div className="test-view" data-address={address} />
  }
  return { Counted, renders }
}

async function setup() {
  const root = new Context()
  await root.use(MemoryFileSystem, { 'a.md': 'a', 'b.md': 'b', 'c.md': 'c' })
  await root.use(I18n, { locale: 'en' })
  root.i18n.define(coreMessages)
  await root.use(Vault)
  await root.use(Config)
  await root.use(Addresses)
  await root.use(Decorations)
  await root.use(Views)
  await root.use(PluginManager, { catalog: [] })
  await root.use(Actions)
  // the status bar counts the links to the current note
  root.provide('remote', { subscribe: () => () => {}, service: () => ({ backlinks: async () => [] }) } as never)
  await root.use(Workspace, { clientKind: 'test', saveDelay: 0 })
  await root.use(fileAddresses)
  await settle()
  const counted = counting()
  root.views.register({ id: 'test.md', title: () => 'md', patterns: [{ file: ['md'] }], scale: 'page', component: counted.Counted })
  const host = document.createElement('div')
  document.body.append(host)
  const react = createRoot(host)
  act(() =>
    react.render(
      <FrameworkContext.Provider value={root}>
        <CordisContext.Provider value={root}>
          <Workbench ctx={root} />
        </CordisContext.Provider>
      </FrameworkContext.Provider>,
    ),
  )
  cleanups.push(() => {
    act(() => react.unmount())
    host.remove()
  })
  return { root, host, ...counted }
}

const firstStageStack = (root: Context) => stacksOf(root.workspace.layout.getSnapshot().stage)[0]!.id

describe('workbench', () => {
  it('shows the current tab’s marks and the vault’s in the status bar, two per plugin at most', async () => {
    const { root, host } = await setup()
    root.decorations.register({
      id: 'git',
      decorate: (address, emit) => {
        if (address.scheme === 'path' && address.folder) emit([{ label: 'main', kind: 'text' }])
        else emit(['M', 'A', 'U'].map((letter) => ({ kind: 'letter' as const, letter, label: letter })))
        return () => {}
      },
    })
    act(() => {
      root.workspace.open('a.md')
    })
    const bar = host.querySelector('.topos-statusbar')!
    expect([...bar.querySelectorAll('.topos-mark-letter')].map((el) => el.textContent)).toEqual(['M', 'A'])
    expect(bar.querySelector('.topos-badge')?.textContent).toBe('main')
  })

  it('draws a page in a dialog through the page shell, and closes it', async () => {
    const { root } = await setup()
    const host = document.createElement('div')
    document.body.append(host)
    const react = createRoot(host)
    act(() =>
      react.render(
        <FrameworkContext.Provider value={root}>
          <ModalPage ctx={root} />
        </FrameworkContext.Provider>,
      ),
    )
    act(() => {
      root.workspace.openModal('b.md')
    })
    expect(host.querySelector('.topos-modal-page .topos-pane[data-area="modal"] .test-view')?.getAttribute('data-address')).toBe('b.md')
    act(() => (host.querySelector('.topos-modal-page .topos-pane-header button[aria-label="Close"]') as HTMLElement).click())
    expect(root.workspace.modal.getSnapshot()).toBeNull()
    expect(host.querySelector('.topos-modal-page')).toBeNull()
    act(() => react.unmount())
    host.remove()
  })

  it('mounts a tab’s view the first time it is shown, and keeps it mounted after', async () => {
    const { root, host } = await setup()
    let a!: string
    act(() => {
      a = root.workspace.open('a.md')
    })
    act(() => {
      root.workspace.open('b.md', { newTab: true })
    })
    const views = () => [...host.querySelectorAll('.test-view')].map((el) => el.getAttribute('data-address'))
    // a.md was shown before b.md opened beside it
    expect(views()).toEqual(['a.md', 'b.md'])
    // a tab opened and left before it was ever shown is not mounted
    let c!: string
    act(() => {
      c = root.workspace.open('c.md', { newTab: true })
      root.workspace.activate(a)
    })
    expect(views()).toEqual(['a.md', 'b.md'])
    act(() => root.workspace.activate(c))
    act(() => root.workspace.activate(a))
    expect(views()).toEqual(['a.md', 'b.md', 'c.md'])
  })

  it('hides a collapsed side dock whole, keeping its views, and brings it back', async () => {
    const { root, host } = await setup()
    act(() => {
      root.workspace.open('a.md')
      root.workspace.open('b.md', { newTab: true })
    })
    act(() => root.workspace.move(root.workspace.current()!.id, { kind: 'split', stack: firstStageStack(root), side: 'right' }))
    act(() => root.workspace.setDock('left', { collapsed: true }))
    const dock = host.querySelector<HTMLElement>('.topos-dock[data-edge="left"]')!
    expect(dock.dataset.state).toBe('hidden')
    expect(dock.inert).toBe(true)
    // the sheet at the window's left leaves room for the button, the other does not
    const bars = [...host.querySelectorAll('.topos-tabbar[data-area="stage"]')]
    expect(bars.map((bar) => bar.hasAttribute('data-window-start'))).toEqual([true, false])
    const buttons = host.querySelectorAll<HTMLElement>('button[aria-label="Expand the left sidebar"]')
    expect(buttons).toHaveLength(1)
    act(() => buttons[0]!.click())
    expect(host.querySelector('.topos-dock[data-edge="left"]')).toBe(dock)
    expect(dock.dataset.state).toBe('open')
  })

  it('takes what is typed right after opening the search, before the next frame', async () => {
    const { root, host } = await setup()
    root.views.register({
      id: 'core.search',
      title: () => 'Search',
      patterns: [{ topos: 'search' }],
      scale: 'page',
      component: SearchView,
    })
    const frame = vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(0)
    cleanups.push(() => frame.mockRestore())
    act(() => openSearch(root))
    const input = host.querySelector('.topos-search-field input')
    expect(input).not.toBeNull()
    expect(document.activeElement).toBe(input)
  })

  it('closes a tab added to a dock with the middle button, but none that every layout has', async () => {
    const { root, host } = await setup()
    act(() => root.workspace.move(root.workspace.open('a.md', { newTab: true }), { kind: 'edge', edge: 'right' }))
    const tabs = () => [...host.querySelectorAll('.topos-dock-tab')].map((tab) => tab.getAttribute('data-address'))
    const before = tabs()
    expect(before).toHaveLength(4)
    for (const tab of host.querySelectorAll('.topos-dock-tab')) {
      act(() => void tab.dispatchEvent(new MouseEvent('auxclick', { bubbles: true, button: 1 })))
    }
    expect(tabs()).toEqual(before.slice(0, 3))
  })

  it('hides a side dock dragged far past its smallest size, keeping the size it had', async () => {
    const { root, host } = await setup()
    act(() => {
      root.workspace.open('a.md')
    })
    const size = root.workspace.layout.getSnapshot().docks.left.size
    const resizer = host.querySelector<HTMLElement>('.topos-dock[data-edge="left"] .topos-resizer')!
    resizer.setPointerCapture = () => {}
    const pointer = (type: string, clientX: number) => resizer.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX }))
    act(() => {
      pointer('pointerdown', size)
      pointer('pointermove', 140)
    })
    expect(root.workspace.layout.getSnapshot().docks.left.collapsed).toBe(false)
    const collapsed = () => root.workspace.layout.getSnapshot().docks.left.collapsed
    act(() => pointer('pointermove', 30))
    expect(collapsed()).toBe(true)
    // back out before letting go: it is there again
    act(() => pointer('pointermove', 210))
    expect(collapsed()).toBe(false)
    act(() => {
      pointer('pointermove', 30)
      pointer('pointerup', 30)
    })
    expect(root.workspace.layout.getSnapshot().docks.left).toMatchObject({ collapsed: true, size })
  })

  it('leaves other tabs’ views alone when the layout changes elsewhere, and resizes a dock once on release', async () => {
    const { root, host, renders } = await setup()
    act(() => {
      root.workspace.open('a.md')
    })
    const before = renders.get('a.md')
    act(() => root.workspace.setDock('right', { collapsed: true }))
    act(() => root.workspace.setDock('right', { collapsed: false }))
    expect(renders.get('a.md')).toBe(before)
    const resizer = host.querySelector<HTMLElement>('.topos-dock[data-edge="left"] .topos-resizer')!
    resizer.setPointerCapture = () => {}
    const sizes: number[] = []
    const stop = root.workspace.layout.subscribe(() => sizes.push(root.workspace.layout.getSnapshot().docks.left.size))
    const pointer = (type: string, clientX: number) => resizer.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX }))
    act(() => {
      pointer('pointerdown', 300)
      pointer('pointermove', 320)
      pointer('pointermove', 340)
      pointer('pointerup', 340)
    })
    stop()
    expect(sizes).toHaveLength(1)
    expect(renders.get('a.md')).toBe(before)
  })
})
