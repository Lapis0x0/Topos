import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type DragEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react'
import type { Context } from '@topos/cordis'
import { Icon, IconButton, liftDragImage, Tooltip, useExitAnimation, useFlip } from '@topos/ui'
import { useObservable, useSelector, useT } from '../ui/hooks.ts'
import { titleOf, useDescriptor } from '../framework/AddressViews.tsx'
import { expandInto } from '../framework/expand.ts'
import { AddressCard } from '../framework/Embed.tsx'
import { ActionMenuHost } from '../framework/ActionMenu.tsx'
import { Observable } from '../store.ts'
import { DockFollowButton, PageShell } from './PageShell.tsx'
import { StatusBar } from './StatusBar.tsx'
import { Welcome } from '../views/Welcome.tsx'
import {
  EDGES,
  stacksOf,
  type Area,
  type Dock,
  type Drop,
  type Edge,
  type LayoutNode,
  type SplitNode,
  type StackNode,
  type TabState,
} from './tree.ts'
import { NEW_TAB, type FloatState } from '../workspace.ts'

/** The data type a dragged tab carries: its id. */
export const TAB_MIME = 'application/x-topos-tab'

/** The tab being dragged, if any; edges show where it can be docked while it is set. */
const dragging = new Observable<string | null>(null)

const draggedTab = (event: DragEvent) => (event.dataTransfer.types.includes(TAB_MIME) ? dragging.getSnapshot() : null)

/**
 * The whole window, title bar included: a desk with the left and right docks
 * running full height, the stage's sheets of paper in the middle with the
 * bottom dock under them, and the floats above everything.
 */
export function Workbench({ ctx, footer }: { ctx: Context; footer?: ReactNode }) {
  const stage = useSelector(ctx.workspace.layout, (layout) => layout.stage)
  // whether each dock shows its panel: the workbench renders when one
  // opens or closes, so the motion below sees it (resizing a dock does not render it)
  const docks = useSelector(ctx.workspace.layout, (layout) =>
    EDGES.map((edge) => (dockShown(layout.docks[edge]) ? 'panel' : 'hidden')).join(' '),
  )
  const drag = useObservable(dragging)
  // the hidden left dock, floating over the stage while the pointer is at the window's edge
  const [peek, setPeek] = useState(false)
  if (peek && !docks.startsWith('hidden')) setPeek(false)
  const endPeek = useCallback(() => setPeek(false), [])
  const ref = useRef<HTMLDivElement>(null)
  // docks slide in from their edge, the stage's sheets give way, new sheets grow in
  useFlip(ref, { size: 'panel' })
  return (
    <div ref={ref} className="topos-workbench" data-docks={docks} data-dragging={drag ? 'true' : undefined}>
      <DockArea ctx={ctx} edge="left" footer={footer} peek={peek} />
      <div className="topos-workbench-center">
        <div className="topos-stage">
          <NodeView ctx={ctx} area="stage" node={stage} corners="both" />
        </div>
        <DockArea ctx={ctx} edge="bottom" />
        <StatusBar ctx={ctx} />
      </div>
      <DockArea ctx={ctx} edge="right" />
      <DockToggle ctx={ctx} edge="left" peek={peek} />
      <DockToggle ctx={ctx} edge="right" />
      <PeekEdge ctx={ctx} peek={peek} onStart={() => setPeek(true)} onEnd={endPeek} />
      {drag && EDGES.map((edge) => <EdgeTarget key={edge} ctx={ctx} edge={edge} />)}
      <Floats ctx={ctx} />
      <ActionMenuHost />
    </div>
  )
}

/** While a tab is dragged: a strip along an edge that docks the tab there. */
function EdgeTarget({ ctx, edge }: { ctx: Context; edge: Edge }) {
  const t = useT(ctx)
  const [over, setOver] = useState(false)
  // accepted on enter as well as over: a drop needs one of them accepted, and a browser need not send an over after an enter
  const accept = (event: DragEvent) => {
    if (!draggedTab(event)) return
    event.preventDefault()
    setOver(true)
  }
  return (
    <div
      className="topos-edge-target"
      data-edge={edge}
      data-over={over || undefined}
      aria-label={t(`core.layout.dock.${edge}`)}
      onDragEnter={accept}
      onDragOver={accept}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        const tabId = draggedTab(event)
        setOver(false)
        if (!tabId) return
        event.preventDefault()
        ctx.workspace.move(tabId, { kind: 'edge', edge })
        dragging.set(null)
      }}
    />
  )
}

/** Where the pointer may go beyond a peeking dock before it leaves. */
const PEEK_SLACK = 28

/**
 * While the left dock is hidden, the window's left edge brings it out over
 * the stage; it goes when the pointer moves away over the stage. Pointers over
 * its menus and dialogs, which are outside the workbench, keep it.
 */
function PeekEdge({ ctx, peek, onStart, onEnd }: { ctx: Context; peek: boolean; onStart: () => void; onEnd: () => void }) {
  const hidden = useSelector(ctx.workspace.layout, (layout) => layout.docks.left.collapsed && hasTabs(layout.docks.left))
  const size = useSelector(ctx.workspace.layout, (layout) => layout.docks.left.size)
  const edge = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!peek) return
    const workbench = edge.current!.parentElement!
    const away = (event: PointerEvent) => {
      if (event.buttons === 0 && event.clientX - workbench.getBoundingClientRect().left > size + PEEK_SLACK) onEnd()
    }
    workbench.addEventListener('pointermove', away)
    return () => workbench.removeEventListener('pointermove', away)
  }, [peek, size, onEnd])
  if (!hidden) return null
  return <div ref={edge} className="topos-peek-edge" onPointerEnter={(event) => event.buttons === 0 && onStart()} />
}

/**
 * Shows and hides a side dock. One button for both states: the left one rides
 * on the dock's inner edge and rests in the window's corner while it is hidden.
 */
function DockToggle({ ctx, edge, peek = false }: { ctx: Context; edge: 'left' | 'right'; peek?: boolean }) {
  const t = useT(ctx)
  const any = useSelector(ctx.workspace.layout, (layout) => hasTabs(layout.docks[edge]))
  const open = useSelector(ctx.workspace.layout, (layout) => dockShown(layout.docks[edge]))
  const size = useSelector(ctx.workspace.layout, (layout) => layout.docks[edge].size)
  if (!any) return null
  return (
    <div
      className="topos-dock-toggle"
      data-edge={edge}
      data-open={open || peek || undefined}
      data-flip={`toggle-${edge}`}
      // a peeking dock floats 8 px in from the window's edge
      style={edge === 'left' && (open || peek) ? { left: `calc(var(--topos-dock-live, ${size + (peek ? 8 : 0)}px) - 36px)` } : undefined}
    >
      <IconButton
        icon={edge === 'left' ? 'sidebarLeft' : 'sidebarRight'}
        size="sm"
        label={t(`core.layout.${open ? 'collapse' : 'expand'}.${edge}`)}
        onClick={() => ctx.workspace.toggleDock(edge)}
      />
    </div>
  )
}

/** Dragged narrower than this, a side dock hides. */
const HIDE_BELOW = 110

function DockArea({ ctx, edge, footer, peek = false }: { ctx: Context; edge: Edge; footer?: ReactNode; peek?: boolean }) {
  const t = useT(ctx)
  const dock = useSelector(ctx.workspace.layout, (layout) => layout.docks[edge])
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
      // a hidden side dock waits outside the window, so it can turn back halfway and keeps its views
      data-state={dock.collapsed ? (peek ? 'peek' : 'hidden') : 'open'}
      inert={dock.collapsed && !peek}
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
                ctx.workspace.setDock(edge, { collapsed: true })
              }
            : undefined
        }
      />
    </aside>
  )
}

/** A dock shows its panel unless it is collapsed or has no tabs. */
function dockShown(dock: Dock): boolean {
  return !dock.collapsed && hasTabs(dock)
}

function hasTabs(dock: Dock): boolean {
  return stacksOf(dock.root).some((stack) => stack.tabs.length > 0)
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
 * with the size on release. Dragged well past the smallest size, `onHide` instead.
 */
function DockResizer({
  edge,
  size,
  onMove,
  onEnd,
  onHide,
}: {
  edge: Edge
  size: number
  onMove: (size: number) => void
  onEnd: (size: number) => void
  onHide?: () => void
}) {
  const start = useRef<{ at: number; size: number; now: number } | null>(null)
  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId)
    start.current = { at: edge === 'bottom' ? event.clientY : event.clientX, size, now: size }
  }
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!start.current) return
    const at = edge === 'bottom' ? event.clientY : event.clientX
    const delta = edge === 'left' ? at - start.current.at : start.current.at - at
    if (onHide && start.current.size + delta < HIDE_BELOW) {
      start.current = null
      return onHide()
    }
    start.current.now = Math.max(160, Math.min(720, start.current.size + delta))
    onMove(start.current.now)
  }
  const onPointerUp = () => {
    const done = start.current
    start.current = null
    if (done) onEnd(done.now)
  }
  return (
    <div className="topos-resizer" data-edge={edge} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} />
  )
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
}

const NodeView = memo(function NodeView({ node, ...rest }: NodeProps & { node: LayoutNode }) {
  return node.kind === 'stack' ? <StackView {...rest} stack={node} /> : <SplitView {...rest} split={node} />
})

const SplitView = memo(function SplitView({ ctx, area, corners = 'none', split }: NodeProps & { split: SplitNode }) {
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
          <NodeView ctx={ctx} area={area} node={child} corners={cornersOf(corners, split, i)} />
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
  const row = split.direction === 'row'
  return (
    <div
      className="topos-resizer"
      data-direction={split.direction}
      onPointerDown={(event) => {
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
        if (done && done.now !== done.sizes) onEnd(done.now)
      }}
    />
  )
}

type Zone = 'center' | 'left' | 'right' | 'top' | 'bottom'

function zoneAt(event: DragEvent<HTMLElement>): Zone {
  const box = event.currentTarget.getBoundingClientRect()
  const x = (event.clientX - box.left) / box.width
  const y = (event.clientY - box.top) / box.height
  const edges: [Zone, number][] = [
    ['left', x],
    ['right', 1 - x],
    ['top', y],
    ['bottom', 1 - y],
  ]
  const [zone, distance] = edges.reduce((best, entry) => (entry[1] < best[1] ? entry : best))
  return distance < 0.25 ? zone : 'center'
}

const StackView = memo(function StackView({ ctx, area, corners = 'none', stack }: NodeProps & { stack: StackNode }) {
  const t = useT(ctx)
  const focused = useSelector(ctx.workspace.layout, (layout) => layout.focused === stack.id)
  const firstOfDock = useSelector(
    ctx.workspace.layout,
    (layout) => area !== 'stage' && stacksOf(layout.docks[area].root)[0]?.id === stack.id,
  )
  // the stack in the window's top left corner leaves room for macOS's window buttons
  const leftShown = useSelector(ctx.workspace.layout, (layout) => dockShown(layout.docks.left))
  const touchesLeft = corners === 'left' || corners === 'both'
  const windowStart = area === 'left' ? firstOfDock : touchesLeft && !leftShown
  // and the one in either top corner for the dock's button
  const rightShown = useSelector(ctx.workspace.layout, (layout) => dockShown(layout.docks.right))
  const touchesRight = corners === 'right' || corners === 'both'
  const toggleRoom = (area === 'left' || area === 'right') && firstOfDock ? 'end' : touchesRight && !rightShown ? 'end' : undefined
  const front = stack.tabs.find((tab) => tab.id === stack.active)
  const [zone, setZone] = useState<Zone | null>(null)
  // a new tab grows in, a closed one fades, the others slide over; switching tabs does not move
  const tabbar = useRef<HTMLDivElement>(null)
  useFlip(tabbar)
  // a tab's view is mounted the first time the tab is shown, then kept, so it keeps its editor state
  const [shown, setShown] = useState<ReadonlySet<string>>(() => new Set(stack.active ? [stack.active] : []))
  if (stack.active && !shown.has(stack.active)) setShown(new Set(shown).add(stack.active))
  const drop = (event: DragEvent<HTMLElement>, target: Drop) => {
    const tabId = draggedTab(event)
    setZone(null)
    if (!tabId) return
    event.preventDefault()
    ctx.workspace.move(tabId, target)
    dragging.set(null)
  }
  // accepted on enter as well as over: a drop needs one of them accepted, and a browser need not send an over after an enter
  const acceptTab = (event: DragEvent<HTMLElement>) => {
    if (draggedTab(event)) event.preventDefault()
  }
  const acceptZone = (event: DragEvent<HTMLElement>) => {
    if (!draggedTab(event)) return
    event.preventDefault()
    setZone(zoneAt(event))
  }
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
        data-toggle-room={toggleRoom}
        onDragEnter={acceptTab}
        onDragOver={acceptTab}
        onDrop={(event) => {
          const over = (event.target as Element).closest<HTMLElement>('[data-tab-index]')
          drop(event, { kind: 'stack', stack: stack.id, index: over ? Number(over.dataset.tabIndex) : undefined })
        }}
      >
        {stack.tabs.map((tab, index) => (
          <TabHandle key={tab.id} ctx={ctx} area={area} tab={tab} index={index} selected={tab.id === stack.active} />
        ))}
        {area === 'stage' && (
          <IconButton
            icon="plus"
            size="sm"
            label={t('core.tabs.new')}
            onClick={() => {
              // it opens beside the current tab, so this stack's comes first
              if (stack.active) ctx.workspace.activate(stack.active)
              ctx.workspace.open(NEW_TAB, { newTab: true })
            }}
          />
        )}
        <span className="topos-tabbar-spacer" />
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
      <div
        className="topos-stack-body"
        onDragEnter={acceptZone}
        onDragOver={acceptZone}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setZone(null)
        }}
        onDrop={(event) => {
          const at = zoneAt(event)
          drop(event, at === 'center' ? { kind: 'stack', stack: stack.id } : { kind: 'split', stack: stack.id, side: at })
        }}
      >
        {area === 'stage' && <div className="topos-sheet" data-flip={`sheet-${stack.id}`} data-flip-by="box" data-flip-from="none" />}
        {stack.tabs.map((tab) =>
          shown.has(tab.id) ? <PageShell key={tab.id} ctx={ctx} tab={tab} area={area} active={tab.id === stack.active} /> : null,
        )}
        {stack.tabs.length === 0 && area === 'stage' && <Welcome />}
        {zone && <div className="topos-drop-indicator" data-zone={zone} />}
      </div>
    </div>
  )
})

function TabHandle({ ctx, area, tab, index, selected }: { ctx: Context; area: Area; tab: TabState; index: number; selected: boolean }) {
  const t = useT(ctx)
  const state = useDescriptor(ctx, tab.address)
  const title = titleOf(state, tab.address)
  const icon = state.status === 'ready' ? state.descriptor.icon : 'file'
  const common = {
    draggable: true,
    'data-flip': tab.id,
    'data-flip-from': 'grow',
    'data-tab-index': index,
    'data-address': tab.address,
    'data-active': selected || undefined,
    onDragStart: (event: DragEvent<HTMLElement>) => {
      liftDragImage(event, event.currentTarget)
      event.dataTransfer.setData(TAB_MIME, tab.id)
      event.dataTransfer.effectAllowed = 'move'
      dragging.set(tab.id)
    },
    onDragEnd: () => dragging.set(null),
  }
  if (area !== 'stage') {
    return (
      <span className="topos-dock-tab" {...common}>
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
    <span className="topos-tab" {...common}>
      <button
        type="button"
        role="tab"
        aria-selected={selected}
        className="topos-tab-title"
        title={tab.address}
        onClick={() => ctx.workspace.activate(tab.id)}
      >
        {title}
      </button>
      <button
        type="button"
        className="topos-tab-close"
        aria-label={t('core.tabs.close', { name: title })}
        onClick={() => ctx.workspace.close(tab.id)}
      >
        <Icon icon="close" size={12} />
      </button>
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
  const [top, setTop] = useState(float.y)
  // open above the anchor when the float would run off the bottom of the window
  useLayoutEffect(() => {
    const element = ref.current
    if (!element) return
    const place = () => {
      const height = element.offsetHeight
      if (float.y + height <= innerHeight - 8) setTop(float.y)
      else setTop(Math.max(8, float.above !== undefined ? float.above - 6 - height : innerHeight - 8 - height))
    }
    place()
    // the card's content arrives after the first layout
    const observer = new ResizeObserver(place)
    observer.observe(element)
    return () => observer.disconnect()
  }, [float.y, float.above])
  return (
    <div
      ref={ref}
      className="topos-float"
      data-float={float.id}
      data-kept={float.kept || undefined}
      style={{ left: float.x, top }}
      onPointerLeave={() => {
        if (!ctx.workspace.floats.getSnapshot().find((f) => f.id === float.id)?.kept) ctx.workspace.closeFloat(float.id)
      }}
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
