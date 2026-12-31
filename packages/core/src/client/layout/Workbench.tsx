import {
  memo,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react'
import type { Context } from '@topos/cordis'
import { Icon, IconButton, Menu, Tooltip, useExitAnimation, useFlip } from '@topos/ui'
import { useObservable, useSelector, useT } from '../ui/hooks.ts'
import { titleOf, useDescriptor } from '../framework/AddressViews.tsx'
import { expandInto } from '../framework/expand.ts'
import { AddressCard } from '../framework/Embed.tsx'
import { ActionMenuHost, actionEntries } from '../framework/ActionMenu.tsx'
import { pressTab, tabDrag } from './tab-drag.ts'
import { DockFollowButton, PageShell } from './PageShell.tsx'
import { StatusBar } from './StatusBar.tsx'
import { EDGES, stacksOf, type Area, type Edge, type LayoutNode, type SplitNode, type StackNode, type TabState } from './tree.ts'
import { DEFAULT_DOCKED, NEW_TAB, type FloatState, type Side } from '../workspace.ts'

/** The narrowest window, in pixels, with each side dock beside the stage. */
const ROOM = { left: 720, right: 1080 }

/**
 * The whole window, title bar included: the left and right docks running full
 * height, the stage's pages in the middle, up to the docks' sides, with the
 * bottom dock under them, and the floats above everything.
 */
export function Workbench({ ctx, footer }: { ctx: Context; footer?: ReactNode }) {
  const stage = useSelector(ctx.workspace.layout, (layout) => layout.stage)
  // the workbench renders when a dock comes or goes, so the motion below sees it (resizing one does not render it)
  const docks = useObservable(ctx.workspace.docks)
  const bottom = useSelector(ctx.workspace.layout, (layout) => layout.docks.bottom.collapsed)
  const drag = useSelector(tabDrag, (held) => held !== null && !held.landing)
  const ref = useRef<HTMLDivElement>(null)
  // docks slide in from their edge, the stage's sheets give way, new sheets grow in
  useFlip(ref, { size: 'panel' })
  // a narrow window has no room for the docks beside the stage
  useLayoutEffect(() => {
    const workbench = ref.current!
    const fit = () => {
      const width = workbench.offsetWidth
      if (width > 0) ctx.workspace.setRoom({ left: width >= ROOM.left, right: width >= ROOM.right })
    }
    fit()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(fit)
    observer.observe(workbench)
    return () => observer.disconnect()
  }, [ctx])
  const floating = docks.left === 'float' || docks.right === 'float'
  useEffect(() => {
    if (!floating) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) ctx.workspace.floatDock(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [ctx, floating])
  return (
    <div
      ref={ref}
      className="topos-workbench"
      data-left={docks.left}
      data-right={docks.right}
      data-bottom={bottom ? 'collapsed' : undefined}
      data-dragging={drag ? 'true' : undefined}
    >
      <DockArea ctx={ctx} edge="left" footer={footer} />
      <div className="topos-workbench-center" onPointerDownCapture={() => ctx.workspace.floatDock(null)}>
        <div className="topos-stage">
          <NodeView ctx={ctx} area="stage" node={stage} corners="both" />
        </div>
        <DockArea ctx={ctx} edge="bottom" />
      </div>
      <DockArea ctx={ctx} edge="right" />
      <StatusBar ctx={ctx} />
      <DockToggle ctx={ctx} edge="left" />
      <DockToggle ctx={ctx} edge="right" />
      {drag && EDGES.map((edge) => <EdgeTarget key={edge} ctx={ctx} edge={edge} />)}
      <Floats ctx={ctx} />
      <ActionMenuHost />
    </div>
  )
}

/** While a tab is dragged: a strip along an edge that docks the tab there. */
function EdgeTarget({ ctx, edge }: { ctx: Context; edge: Edge }) {
  const t = useT(ctx)
  const over = useSelector(tabDrag, (held) => held?.over?.kind === 'edge' && held.over.edge === edge)
  return <div className="topos-edge-target" data-edge={edge} data-over={over || undefined} aria-label={t(`core.layout.dock.${edge}`)} />
}

/** Where the pointer may go beyond a peeking dock before it leaves. */
const PEEK_SLACK = 28

/**
 * While the left dock is hidden, the window's left edge brings it out over
 * the stage; it goes when the pointer moves away over the stage. Pointers over
 * its menus and dialogs, which are outside the app, keep it.
 */
export function PeekEdge({ ctx }: { ctx: Context }) {
  const state = useSelector(ctx.workspace.docks, (docks) => docks.left)
  const size = useSelector(ctx.workspace.layout, (layout) => layout.docks.left.size)
  const edge = useRef<HTMLDivElement>(null)
  // brought out by its button it stays until the stage is pressed; from the edge it goes with the pointer
  const [peeking, setPeeking] = useState(false)
  if (peeking && state !== 'float') setPeeking(false)
  useEffect(() => {
    if (!peeking) return
    const app = edge.current!.parentElement!
    const workbench = app.querySelector('.topos-workbench')!
    const away = (event: PointerEvent) => {
      if (event.buttons === 0 && event.clientX - workbench.getBoundingClientRect().left > size + PEEK_SLACK) ctx.workspace.floatDock(null)
    }
    app.addEventListener('pointermove', away)
    return () => app.removeEventListener('pointermove', away)
  }, [ctx, peeking, size])
  if (state !== 'hidden' && state !== 'float') return null
  return (
    <div
      ref={edge}
      className="topos-peek-edge"
      onPointerEnter={(event) => {
        if (event.buttons !== 0 || state === 'float') return
        ctx.workspace.floatDock('left')
        setPeeking(true)
      }}
    />
  )
}

/**
 * Shows and hides a side dock. One button for both states: the left one rides
 * on the dock's inner edge and rests in the window's corner while it is hidden.
 */
function DockToggle({ ctx, edge }: { ctx: Context; edge: Side }) {
  const t = useT(ctx)
  const state = useSelector(ctx.workspace.docks, (docks) => docks[edge])
  const shown = state === 'open' || state === 'float'
  const size = useSelector(ctx.workspace.layout, (layout) => layout.docks[edge].size)
  if (state === 'none') return null
  return (
    <div
      className="topos-dock-toggle"
      data-edge={edge}
      data-open={shown || undefined}
      data-flip={`toggle-${edge}`}
      // a floating dock is 8 px in from the window's edge
      style={
        edge === 'left' && shown ? { left: `calc(var(--topos-dock-live, ${size + (state === 'float' ? 8 : 0)}px) - 36px)` } : undefined
      }
    >
      <IconButton
        icon={edge === 'left' ? 'sidebarLeft' : 'sidebarRight'}
        size="sm"
        label={t(`core.layout.${state === 'open' ? 'collapse' : 'expand'}.${edge}`)}
        onClick={() => ctx.workspace.toggleDock(edge)}
      />
    </div>
  )
}

/** The least a dock is dragged to, and how far below that a side dock hides. */
const SMALLEST = { side: 200, bottom: 160 }
const HIDE_BELOW = 50

function DockArea({ ctx, edge, footer }: { ctx: Context; edge: Edge; footer?: ReactNode }) {
  const t = useT(ctx)
  const dock = useSelector(ctx.workspace.layout, (layout) => layout.docks[edge])
  // a hidden side dock waits outside the window, so it can turn back halfway and keeps its views
  const state = useSelector(ctx.workspace.docks, (docks) => (edge === 'bottom' ? 'open' : docks[edge]))
  // the size while its border is dragged; the layout changes once, on release
  const [live, setLive] = useState<number | null>(null)
  const tabs = stacksOf(dock.root).flatMap((stack) => stack.tabs)
  const panel = useRef<HTMLElement>(null)
  const side = edge !== 'bottom'
  // the button on the left dock's edge follows the drag too
  const resize = (size: number | null) => {
    setLive(size)
    const workbench = panel.current?.closest<HTMLElement>('.topos-workbench')
    if (edge !== 'left' || !workbench) return
    if (size === null) workbench.style.removeProperty('--topos-dock-live')
    else workbench.style.setProperty('--topos-dock-live', `${size}px`)
  }
  if (tabs.length === 0) return null
  if (!side && dock.collapsed) {
    return (
      <div className="topos-dock-rail" data-edge={edge} data-flip={`rail-${edge}`} data-flip-from="fade">
        {tabs.map((tab) => (
          <RailTab key={tab.id} ctx={ctx} tab={tab} />
        ))}
        <span className="topos-dock-rail-spacer" />
        <IconButton
          icon="sidebarBottom"
          size="sm"
          label={t('core.layout.expand.bottom')}
          onClick={() => ctx.workspace.setDock(edge, { collapsed: false })}
        />
      </div>
    )
  }
  return (
    <aside
      ref={panel}
      className="topos-dock"
      data-edge={edge}
      data-state={state}
      inert={state === 'hidden'}
      data-flip={`dock-${edge}`}
      data-flip-from={edge === 'bottom' ? 'down' : edge}
      style={edge === 'bottom' ? { height: live ?? dock.size } : { width: live ?? dock.size }}
    >
      <NodeView ctx={ctx} area={edge} node={dock.root} />
      {edge === 'left' && footer && <div className="topos-dock-footer">{footer}</div>}
      <DockResizer
        edge={edge}
        size={dock.size}
        onMove={resize}
        onEnd={(size) => {
          resize(null)
          ctx.workspace.setDock(edge, { size })
        }}
        onHide={
          side
            ? () => {
                resize(null)
                if (state === 'float') ctx.workspace.floatDock(null)
                else ctx.workspace.setDock(edge, { collapsed: true })
              }
            : undefined
        }
        onShow={() => (state === 'float' ? ctx.workspace.floatDock(edge as Side) : ctx.workspace.setDock(edge, { collapsed: false }))}
      />
    </aside>
  )
}

/** Which of the stage's top corners a part of it touches: the buttons of hidden docks sit there. */
type Corners = 'none' | 'left' | 'right' | 'both'

/** The corners child `index` of a split keeps of the split's own. */
function cornersOf(corners: Corners, split: SplitNode, index: number): Corners {
  if (split.direction === 'column') return index === 0 ? corners : 'none'
  const left = index === 0 && (corners === 'left' || corners === 'both')
  const right = index === split.children.length - 1 && (corners === 'right' || corners === 'both')
  return left && right ? 'both' : left ? 'left' : right ? 'right' : 'none'
}

function RailTab({ ctx, tab }: { ctx: Context; tab: TabState }) {
  const state = useDescriptor(ctx, tab.address)
  return (
    <IconButton
      icon={state.status === 'ready' ? state.descriptor.icon : 'file'}
      size="sm"
      label={titleOf(state, tab.address)}
      // by id: two tabs may show the same address
      onClick={() => ctx.workspace.showTab(tab.id)}
    />
  )
}

/**
 * Drag the inner border of a dock to resize it: `onMove` while dragging, `onEnd`
 * with the size on release. Dragged well past the smallest size it hides, and
 * comes back when dragged out again before letting go.
 */
function DockResizer({
  edge,
  size,
  onMove,
  onEnd,
  onHide,
  onShow,
}: {
  edge: Edge
  size: number
  onMove: (size: number) => void
  onEnd: (size: number) => void
  onHide?: () => void
  onShow: () => void
}) {
  const [dragging, setDragging] = useState(false)
  const stop = useRef<(() => void) | undefined>(undefined)
  useEffect(() => () => stop.current?.(), [])
  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    event.preventDefault()
    // the pointer keeps its shape wherever it goes
    event.currentTarget.setPointerCapture(event.pointerId)
    const along = (at: { clientX: number; clientY: number }) => (edge === 'bottom' ? at.clientY : at.clientX)
    const start = along(event)
    const smallest = edge === 'bottom' ? SMALLEST.bottom : SMALLEST.side
    let now = size
    let hidden = false
    // on the window: a hidden dock is out of it, and gets no events of its own
    const move = (at: PointerEvent) => {
      const delta = along(at) - start
      const wanted = size + (edge === 'left' ? delta : -delta)
      if (onHide && wanted < HIDE_BELOW) {
        if (!hidden) onHide()
        hidden = true
        return
      }
      if (hidden && wanted < smallest) return
      if (hidden) onShow()
      hidden = false
      now = Math.max(smallest, Math.min(720, wanted))
      onMove(now)
    }
    const end = () => {
      stop.current?.()
      if (!hidden && now !== size) onEnd(now)
    }
    stop.current = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
      stop.current = undefined
      setDragging(false)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
    setDragging(true)
  }
  return <div className="topos-resizer" data-edge={edge} data-dragging={dragging || undefined} onPointerDown={onPointerDown} />
}

/*
 * The layout tree keeps every node it does not change, so each part below
 * is memoized on its node: a change re-renders only the path down to it, and
 * the views of other tabs are left alone.
 */
interface NodeProps {
  ctx: Context
  area: Area
  corners?: Corners
  /** Whether it reaches the top of the window, where a bar's empty parts move the window. Default true. */
  top?: boolean
}

const NodeView = memo(function NodeView({ node, ...rest }: NodeProps & { node: LayoutNode }) {
  return node.kind === 'stack' ? <StackView {...rest} stack={node} /> : <SplitView {...rest} split={node} />
})

const SplitView = memo(function SplitView({ ctx, area, corners = 'none', top = true, split }: NodeProps & { split: SplitNode }) {
  const container = useRef<HTMLDivElement>(null)
  // the sizes while a border is dragged; the layout changes once, on release
  const [live, setLive] = useState<number[] | null>(null)
  const sizes = live ?? split.sizes
  const total = sizes.reduce((a, b) => a + b, 0)
  return (
    <div ref={container} className="topos-split" data-direction={split.direction} data-split={split.id}>
      {split.children.map((child, i) => (
        <div key={child.id} className="topos-split-child" style={{ flexGrow: sizes[i]! / total, flexBasis: 0 }}>
          {i > 0 && (
            <SplitResizer
              split={split}
              index={i}
              container={container}
              onMove={setLive}
              onEnd={(next) => {
                setLive(null)
                ctx.workspace.resize(split.id, next)
              }}
            />
          )}
          <NodeView
            ctx={ctx}
            area={area}
            node={child}
            corners={cornersOf(corners, split, i)}
            top={top && (split.direction === 'row' || i === 0)}
          />
        </div>
      ))}
    </div>
  )
})

/** The border before child `index`: dragging it moves space between that child and the one before. */
function SplitResizer({
  split,
  index,
  container,
  onMove,
  onEnd,
}: {
  split: SplitNode
  index: number
  container: React.RefObject<HTMLDivElement | null>
  onMove: (sizes: number[]) => void
  onEnd: (sizes: number[]) => void
}) {
  const start = useRef<{ at: number; sizes: number[]; length: number; now: number[] } | null>(null)
  const [dragging, setDragging] = useState(false)
  const row = split.direction === 'row'
  return (
    <div
      className="topos-resizer"
      data-direction={split.direction}
      data-dragging={dragging || undefined}
      onPointerDown={(event) => {
        setDragging(true)
        event.currentTarget.setPointerCapture(event.pointerId)
        const box = container.current!.getBoundingClientRect()
        start.current = {
          at: row ? event.clientX : event.clientY,
          sizes: split.sizes,
          length: row ? box.width : box.height,
          now: split.sizes,
        }
      }}
      onPointerMove={(event) => {
        const from = start.current
        if (!from) return
        const total = from.sizes.reduce((a, b) => a + b, 0)
        const delta = (((row ? event.clientX : event.clientY) - from.at) / from.length) * total
        const before = from.sizes[index - 1]!
        const after = from.sizes[index]!
        const min = total * 0.08
        const moved = Math.max(min - before, Math.min(after - min, delta))
        const sizes = [...from.sizes]
        sizes[index - 1] = before + moved
        sizes[index] = after - moved
        from.now = sizes
        onMove(sizes)
      }}
      onPointerUp={() => {
        const done = start.current
        start.current = null
        setDragging(false)
        if (done && done.now !== done.sizes) onEnd(done.now)
      }}
    />
  )
}

const StackView = memo(function StackView({ ctx, area, corners = 'none', top = true, stack }: NodeProps & { stack: StackNode }) {
  const t = useT(ctx)
  const focused = useSelector(ctx.workspace.layout, (layout) => layout.focused === stack.id)
  const firstOfDock = useSelector(
    ctx.workspace.layout,
    (layout) => area !== 'stage' && stacksOf(layout.docks[area].root)[0]?.id === stack.id,
  )
  // the stack in the window's top left corner leaves room for macOS's window buttons
  const leftShown = useSelector(ctx.workspace.docks, (docks) => docks.left === 'open')
  const touchesLeft = corners === 'left' || corners === 'both'
  const windowStart = area === 'left' ? firstOfDock : touchesLeft && !leftShown
  // and the one in either top corner for the dock's button
  const rightShown = useSelector(ctx.workspace.docks, (docks) => docks.right === 'open')
  const touchesRight = corners === 'right' || corners === 'both'
  const toggleRoom = (area === 'left' || area === 'right') && firstOfDock ? 'end' : touchesRight && !rightShown ? 'end' : undefined
  const front = stack.tabs.find((tab) => tab.id === stack.active)
  // where a dragged tab would land on this stack's page
  const zone = useSelector(tabDrag, (held) => {
    const over = held?.over
    if (over?.kind === 'split' && over.stack === stack.id) return over.side
    return over?.kind === 'stack' && over.stack === stack.id && over.index === undefined ? 'center' : undefined
  })
  // a new tab grows in, a closed one fades, the others slide over; switching tabs does not move
  const tabbar = useRef<HTMLDivElement>(null)
  // while tabs are closed one after another they are in place at once: the next press may come before a slide ends
  useFlip(tabbar, { when: () => !tabbar.current?.hasAttribute('data-tabs-held') })
  // closing tabs one after another: they keep their width until the pointer leaves, so the next close button comes under it
  // `room` is what the closed ones took: without it a bar scrolled to its end would move back
  const [held, setHeld] = useState<{ width: number; room: number } | null>(null)
  // the tab in front is in sight, however many there are; closing another does not move the bar
  const seen = useRef<{ active?: string | null; count: number }>({ count: 0 })
  useLayoutEffect(() => {
    const bar = tabbar.current!
    const before = seen.current
    seen.current = { active: stack.active, count: stack.tabs.length }
    if (before.active === stack.active && stack.tabs.length < before.count) return
    const handle = [...bar.querySelectorAll<HTMLElement>('[data-tab-index]')].find((other) => other.dataset.flip === stack.active)
    if (!handle) return
    const start = handle.offsetLeft - bar.offsetLeft
    const end = start + handle.offsetWidth
    const room = area === 'stage' ? 72 : 8
    if (start - 8 < bar.scrollLeft) bar.scrollLeft = start - 18
    else if (end + room > bar.scrollLeft + bar.clientWidth) bar.scrollLeft = end + room - bar.clientWidth
  }, [stack.active, stack.tabs.length, area])
  const [menu, setMenu] = useState<{ tab: string; x: number; y: number } | null>(null)
  const [list, setList] = useState<{ titles: string[]; x: number; y: number } | null>(null)
  // a tab's view is mounted the first time the tab is shown, then kept, so it keeps its editor state
  const [shown, setShown] = useState<ReadonlySet<string>>(() => new Set(stack.active ? [stack.active] : []))
  if (stack.active && !shown.has(stack.active)) setShown(new Set(shown).add(stack.active))
  return (
    <div
      className="topos-stack"
      data-stack={stack.id}
      data-area={area}
      data-focused={focused || undefined}
      data-flip={area === 'stage' ? `stack-${stack.id}` : undefined}
      data-flip-from={area === 'stage' ? 'shrink' : undefined}
    >
      <div
        ref={tabbar}
        className="topos-tabbar"
        role="tablist"
        data-area={area}
        data-window-start={windowStart || undefined}
        data-window-top={(top && area !== 'bottom') || undefined}
        data-toggle-room={toggleRoom}
        style={held ? ({ '--topos-tab-width': `${held.width}px` } as CSSProperties) : undefined}
        data-tabs-held={held ? true : undefined}
        onPointerLeave={() => setHeld(null)}
        onWheel={(event) => {
          // a mouse's wheel only turns one way
          if (event.deltaX === 0) event.currentTarget.scrollLeft += event.deltaY
        }}
      >
        {stack.tabs.map((tab, index) => (
          <TabHandle
            key={tab.id}
            ctx={ctx}
            area={area}
            tab={tab}
            index={index}
            selected={tab.id === stack.active}
            only={stack.tabs.length === 1}
            onMenu={(at) => setMenu({ tab: tab.id, ...at })}
            // 2 px: the gap between two tabs
            onClosing={(width) =>
              // after the last one none comes under the pointer: they may as well grow
              setHeld((now) => (index === stack.tabs.length - 1 ? null : { width, room: (now?.room ?? 0) + width + 2 }))
            }
          />
        ))}
        {area === 'stage' && (
          <span className="topos-tabbar-new">
            <IconButton
              icon="plus"
              size="sm"
              label={t('core.tabs.new')}
              onClick={() => {
                // it opens in the current tab's stack, so this one's comes first
                if (stack.active) ctx.workspace.activate(stack.active)
                ctx.workspace.open(NEW_TAB, { newTab: true, last: true })
              }}
            />
          </span>
        )}
        <span className="topos-tabbar-spacer" style={held ? { minWidth: held.room } : undefined} />
        {area === 'stage' && (
          <span className="topos-tabbar-all">
            <IconButton
              icon="chevronDown"
              size="sm"
              label={t('core.tabs.all')}
              onClick={(event) => {
                const box = event.currentTarget.getBoundingClientRect()
                // by the names their handles show
                const titles = [...tabbar.current!.querySelectorAll('.topos-tab-title')].map((title) => title.textContent ?? '')
                setList({ titles, x: box.right - 240, y: box.bottom + 4 })
              }}
            />
          </span>
        )}
        {area !== 'stage' && front && <DockFollowButton ctx={ctx} tab={front} />}
        {firstOfDock && area === 'bottom' && (
          <IconButton
            icon="sidebarBottom"
            size="sm"
            label={t('core.layout.collapse.bottom')}
            onClick={() => ctx.workspace.setDock('bottom', { collapsed: true })}
          />
        )}
      </div>
      <div className="topos-stack-body">
        {area === 'stage' && <div className="topos-sheet" data-flip={`sheet-${stack.id}`} data-flip-by="box" data-flip-from="none" />}
        {stack.tabs.map((tab) =>
          shown.has(tab.id) ? <PageShell key={tab.id} ctx={ctx} tab={tab} area={area} active={tab.id === stack.active} /> : null,
        )}
        {zone && <div className="topos-drop-indicator" data-zone={zone} />}
      </div>
      {menu && <TabMenu ctx={ctx} area={area} stack={stack} tab={menu.tab} at={menu} onClose={() => setMenu(null)} />}
      {list && <TabList ctx={ctx} stack={stack} titles={list.titles} at={list} onClose={() => setList(null)} />}
    </div>
  )
})

/** Every tab of a stack by name, for when their handles are too narrow to read. */
function TabList({
  ctx,
  stack,
  titles,
  at,
  onClose,
}: {
  ctx: Context
  stack: StackNode
  titles: readonly string[]
  at: { x: number; y: number }
  onClose: () => void
}) {
  const t = useT(ctx)
  return (
    <Menu
      label={t('core.tabs.all')}
      at={at}
      onClose={onClose}
      entries={[
        ...stack.tabs.map((tab, index) => ({
          id: tab.id,
          label: titles[index] ?? tab.address,
          icon: tab.id === stack.active ? ('check' as const) : undefined,
          run: () => ctx.workspace.activate(tab.id),
        })),
        { kind: 'separator' as const },
        {
          id: 'close-all',
          label: t('core.tabs.closeAll'),
          icon: 'close',
          run: () => stack.tabs.forEach((tab) => ctx.workspace.close(tab.id)),
        },
      ]}
    />
  )
}

/** What can be done with a tab; in the stage also with its neighbours, and with the file it shows. */
function TabMenu({
  ctx,
  area,
  stack,
  tab,
  at,
  onClose,
}: {
  ctx: Context
  area: Area
  stack: StackNode
  tab: string
  at: { x: number; y: number }
  onClose: () => void
}) {
  const t = useT(ctx)
  const ids = stack.tabs.map((other) => other.id)
  const others = ids.filter((id) => id !== tab)
  const right = ids.slice(ids.indexOf(tab) + 1)
  const address = stack.tabs.find((other) => other.id === tab)?.address
  const split = (side: 'right' | 'bottom') => {
    if (address === undefined) return
    ctx.workspace.activate(tab)
    ctx.workspace.move(ctx.workspace.open(address, { newTab: true }), { kind: 'split', stack: stack.id, side })
  }
  // opening is what the tab is for already
  const ofPage = address === undefined ? [] : actionEntries(ctx, [address], (action) => action.group !== 'open')
  const close = (which: readonly string[]) => {
    // the tab the menu is of stays, so it comes to the front
    if (!which.includes(tab)) ctx.workspace.activate(tab)
    which.forEach((id) => ctx.workspace.close(id))
  }
  const closeThis = { id: 'close', label: t('core.tabs.closeThis'), icon: 'close' as const, run: () => close([tab]) }
  if (area !== 'stage') return <Menu label={t('core.tabs.menu')} at={at} onClose={onClose} entries={[closeThis]} />
  return (
    <Menu
      label={t('core.tabs.menu')}
      at={at}
      onClose={onClose}
      entries={[
        closeThis,
        { id: 'others', label: t('core.tabs.closeOthers'), disabled: others.length === 0, run: () => close(others) },
        { id: 'right', label: t('core.tabs.closeRight'), disabled: right.length === 0, run: () => close(right) },
        ...(address === undefined || address === NEW_TAB
          ? []
          : [
              { kind: 'separator' as const },
              { id: 'split-right', label: t('core.tabs.splitRight'), icon: 'split' as const, run: () => split('right') },
              { id: 'split-down', label: t('core.tabs.splitDown'), icon: 'splitDown' as const, run: () => split('bottom') },
            ]),
        ...(ofPage.length > 0 ? [{ kind: 'separator' as const }, ...ofPage] : []),
      ]}
    />
  )
}

/** The views every layout has in its docks: nothing else would bring them back. */
const stays = (address: string) => Object.values<string>(DEFAULT_DOCKED).includes(address)

function TabHandle({
  ctx,
  area,
  tab,
  index,
  selected,
  only,
  onMenu,
  onClosing,
}: {
  ctx: Context
  area: Area
  tab: TabState
  index: number
  selected: boolean
  only: boolean
  onMenu: (at: { x: number; y: number }) => void
  /** It is being closed with the pointer; `width` is what it takes in the bar. */
  onClosing: (width: number) => void
}) {
  const t = useT(ctx)
  const state = useDescriptor(ctx, tab.address)
  const title = titleOf(state, tab.address)
  const icon = state.status === 'ready' ? state.descriptor.icon : 'file'
  const held = useSelector(tabDrag, (drag) => drag?.tab === tab.id)
  const common = {
    'data-held': held || undefined,
    'data-flip': tab.id,
    'data-flip-from': 'grow',
    'data-tab-index': index,
    'data-address': tab.address,
    'data-active': selected || undefined,
    onPointerDown: (event: ReactPointerEvent<HTMLElement>) => pressTab(ctx, event, tab.id),
  }
  const closing = {
    onAuxClick: (event: ReactMouseEvent<HTMLElement>) => {
      if (event.button !== 1) return
      onClosing(event.currentTarget.offsetWidth)
      ctx.workspace.close(tab.id)
    },
    onContextMenu: (event: ReactMouseEvent<HTMLElement>) => {
      event.preventDefault()
      onMenu({ x: event.clientX, y: event.clientY })
    },
  }
  if (area !== 'stage') {
    return (
      <span className="topos-dock-tab" {...common} {...(stays(tab.address) ? {} : closing)}>
        <Tooltip label={title}>
          <button
            type="button"
            role="tab"
            aria-selected={selected}
            aria-label={title}
            className="topos-dock-tab-button"
            onClick={() => ctx.workspace.activate(tab.id)}
          >
            <Icon icon={icon} />
            {selected && area !== 'left' && <span className="topos-dock-tab-label">{title}</span>}
          </button>
        </Tooltip>
      </span>
    )
  }
  return (
    <span className="topos-tab" {...common} {...closing}>
      <Tooltip label={title}>
        <button
          type="button"
          role="tab"
          aria-selected={selected}
          className="topos-tab-title"
          onClick={() => ctx.workspace.activate(tab.id)}
        >
          {title}
        </button>
      </Tooltip>
      {/* closing the only new tab would just bring another */}
      {!(only && tab.address === NEW_TAB) && (
        <button
          type="button"
          className="topos-tab-close"
          aria-label={t('core.tabs.close', { name: title })}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => {
            // from the keyboard there is no pointer to leave the bar again
            if (event.detail > 0) onClosing(event.currentTarget.parentElement!.offsetWidth)
            ctx.workspace.close(tab.id)
          }}
        >
          <Icon icon="close" size={14} />
        </button>
      )}
    </span>
  )
}

function Floats({ ctx }: { ctx: Context }) {
  const floats = useObservable(ctx.workspace.floats)
  return (
    <>
      {floats.map((float) => (
        <FloatView key={float.id} ctx={ctx} float={float} />
      ))}
    </>
  )
}

/** The most of the window's height a preview takes, as in its stylesheet. */
const FLOAT_HEIGHT = 0.6

/** A preview floating above the layout. It goes when the pointer leaves, unless the person clicked, scrolled or dragged in it. */
function FloatView({ ctx, float }: { ctx: Context; float: FloatState }) {
  const t = useT(ctx)
  const keep = () => ctx.workspace.keepFloat(float.id)
  const ref = useRef<HTMLDivElement>(null)
  useExitAnimation(ref, { size: 'pop' })
  // the preview becomes the page: it goes, without an exit of its own, as the page grows out of it
  const become = (open: () => string) => {
    const element = ref.current!
    expandInto(element, () => {
      const tab = open()
      ctx.workspace.closeFloat(float.id)
      return tab
    })
    document.querySelectorAll(`.topos-float[data-exiting][data-float="${float.id}"]`).forEach((copy) => copy.remove())
  }
  // on the side of its anchor with the room for it, decided once: its content comes later and must not move it
  const [place] = useState(() => {
    const below = window.innerHeight - 8 - float.y
    const above = float.above === undefined ? 0 : float.above - 14
    const upward = below < window.innerHeight * FLOAT_HEIGHT && above > below
    return upward
      ? { bottom: window.innerHeight - float.above! + 6, maxHeight: Math.min(above, window.innerHeight * FLOAT_HEIGHT) }
      : { top: float.y, maxHeight: Math.min(Math.max(below, 160), window.innerHeight * FLOAT_HEIGHT) }
  })
  return (
    <div
      ref={ref}
      className="topos-float"
      data-float={float.id}
      data-kept={float.kept || undefined}
      style={{ left: float.x, ...place }}
      onPointerDownCapture={keep}
      onWheelCapture={keep}
    >
      <AddressCard
        address={float.address}
        onOpen={() => become(() => ctx.workspace.open(float.address))}
        actions={
          <>
            <IconButton
              icon="split"
              size="sm"
              label={t('core.float.beside')}
              onClick={() => become(() => ctx.workspace.openBeside(float.address))}
            />
            <IconButton icon="pin" size="sm" label={t('core.float.pin')} onClick={() => ctx.workspace.pinFloat(float.id)} />
            <IconButton icon="close" size="sm" label={t('core.float.close')} onClick={() => ctx.workspace.closeFloat(float.id)} />
          </>
        }
      />
    </div>
  )
}
