import { useLayoutEffect, useRef, useState, type DragEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import type { Context } from '@topos/cordis'
import { Icon, IconButton, Tooltip } from '@topos/ui'
import { useObservable, useT } from '../ui/hooks.ts'
import { titleOf, useDescriptor } from '../framework/AddressViews.tsx'
import { AddressCard } from '../framework/Embed.tsx'
import { ActionMenuHost } from '../framework/ActionMenu.tsx'
import { Observable } from '../store.ts'
import { PageShell } from './PageShell.tsx'
import { Welcome } from '../views/Welcome.tsx'
import { EDGES, stacksOf, type Area, type Drop, type Edge, type LayoutNode, type SplitNode, type StackNode, type TabState } from './tree.ts'
import type { FloatState } from '../workspace.ts'

/** The data type a dragged tab carries: its id. */
export const TAB_MIME = 'application/x-topos-tab'

/** The tab being dragged, if any; edges show where it can be docked while it is set. */
const dragging = new Observable<string | null>(null)

const draggedTab = (event: DragEvent) => (event.dataTransfer.types.includes(TAB_MIME) ? dragging.getSnapshot() : null)

/**
 * The whole window below the title bar: the left and right docks running
 * full height, the stage in the middle with the bottom dock under it, and
 * the floats above everything.
 */
export function Workbench({ ctx, footer }: { ctx: Context; footer?: ReactNode }) {
  const layout = useObservable(ctx.workspace.layout)
  const drag = useObservable(dragging)
  return (
    <div className="topos-workbench" data-dragging={drag ? 'true' : undefined}>
      <DockArea ctx={ctx} edge="left" footer={footer} />
      <div className="topos-workbench-center">
        <div className="topos-stage">
          <NodeView ctx={ctx} area="stage" node={layout.stage} />
        </div>
        <DockArea ctx={ctx} edge="bottom" />
      </div>
      <DockArea ctx={ctx} edge="right" />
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
  return (
    <div
      className="topos-edge-target"
      data-edge={edge}
      data-over={over || undefined}
      aria-label={t(`core.layout.dock.${edge}`)}
      onDragOver={(event) => {
        if (!draggedTab(event)) return
        event.preventDefault()
        setOver(true)
      }}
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

function DockArea({ ctx, edge, footer }: { ctx: Context; edge: Edge; footer?: ReactNode }) {
  const t = useT(ctx)
  const dock = useObservable(ctx.workspace.layout).docks[edge]
  const tabs = stacksOf(dock.root).flatMap((stack) => stack.tabs)
  if (dock.collapsed || tabs.length === 0) {
    if (tabs.length === 0 && edge === 'bottom') return null
    return (
      <div className="topos-dock-rail" data-edge={edge}>
        {tabs.map((tab) => (
          <RailTab key={tab.id} ctx={ctx} tab={tab} />
        ))}
        <span className="topos-dock-rail-spacer" />
        <IconButton
          icon={edge === 'left' ? 'sidebarLeft' : edge === 'right' ? 'sidebarRight' : 'sidebarBottom'}
          size="sm"
          label={t(`core.layout.expand.${edge}`)}
          onClick={() => ctx.workspace.setDock(edge, { collapsed: false })}
        />
        {edge === 'left' && footer}
      </div>
    )
  }
  return (
    <aside className="topos-dock" data-edge={edge} style={edge === 'bottom' ? { height: dock.size } : { width: dock.size }}>
      <NodeView ctx={ctx} area={edge} node={dock.root} />
      {edge === 'left' && footer && <div className="topos-dock-footer">{footer}</div>}
      <DockResizer ctx={ctx} edge={edge} size={dock.size} />
    </aside>
  )
}

function RailTab({ ctx, tab }: { ctx: Context; tab: TabState }) {
  const state = useDescriptor(ctx, tab.address)
  return (
    <IconButton
      icon={state.status === 'ready' ? state.descriptor.icon : 'file'}
      size="sm"
      label={titleOf(state, tab.address)}
      onClick={() => ctx.workspace.show(tab.address)}
    />
  )
}

/** Drag the inner border of a dock to resize it. */
function DockResizer({ ctx, edge, size }: { ctx: Context; edge: Edge; size: number }) {
  const start = useRef<{ at: number; size: number } | null>(null)
  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId)
    start.current = { at: edge === 'bottom' ? event.clientY : event.clientX, size }
  }
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!start.current) return
    const at = edge === 'bottom' ? event.clientY : event.clientX
    const delta = edge === 'left' ? at - start.current.at : start.current.at - at
    ctx.workspace.setDock(edge, { size: Math.max(160, Math.min(720, start.current.size + delta)) })
  }
  return (
    <div
      className="topos-resizer"
      data-edge={edge}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={() => (start.current = null)}
    />
  )
}

function NodeView({ ctx, area, node }: { ctx: Context; area: Area; node: LayoutNode }) {
  return node.kind === 'stack' ? <StackView ctx={ctx} area={area} stack={node} /> : <SplitView ctx={ctx} area={area} split={node} />
}

function SplitView({ ctx, area, split }: { ctx: Context; area: Area; split: SplitNode }) {
  const container = useRef<HTMLDivElement>(null)
  const total = split.sizes.reduce((a, b) => a + b, 0)
  return (
    <div ref={container} className="topos-split" data-direction={split.direction} data-split={split.id}>
      {split.children.map((child, i) => (
        <div key={child.id} className="topos-split-child" style={{ flexGrow: split.sizes[i]! / total, flexBasis: 0 }}>
          {i > 0 && <SplitResizer ctx={ctx} split={split} index={i} container={container} />}
          <NodeView ctx={ctx} area={area} node={child} />
        </div>
      ))}
    </div>
  )
}

/** The border before child `index`: dragging it moves space between that child and the one before. */
function SplitResizer({
  ctx,
  split,
  index,
  container,
}: {
  ctx: Context
  split: SplitNode
  index: number
  container: React.RefObject<HTMLDivElement | null>
}) {
  const start = useRef<{ at: number; sizes: number[]; length: number } | null>(null)
  const row = split.direction === 'row'
  return (
    <div
      className="topos-resizer"
      data-direction={split.direction}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId)
        const box = container.current!.getBoundingClientRect()
        start.current = { at: row ? event.clientX : event.clientY, sizes: split.sizes, length: row ? box.width : box.height }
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
        ctx.workspace.resize(split.id, sizes)
      }}
      onPointerUp={() => (start.current = null)}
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

function StackView({ ctx, area, stack }: { ctx: Context; area: Area; stack: StackNode }) {
  const t = useT(ctx)
  const layout = useObservable(ctx.workspace.layout)
  const [zone, setZone] = useState<Zone | null>(null)
  const firstOfDock = area !== 'stage' && stacksOf(layout.docks[area].root)[0]?.id === stack.id
  const drop = (event: DragEvent<HTMLElement>, target: Drop) => {
    const tabId = draggedTab(event)
    setZone(null)
    if (!tabId) return
    event.preventDefault()
    ctx.workspace.move(tabId, target)
    dragging.set(null)
  }
  return (
    <div className="topos-stack" data-stack={stack.id} data-area={area} data-focused={layout.focused === stack.id || undefined}>
      <div
        className="topos-tabbar"
        role="tablist"
        data-area={area}
        onDragOver={(event) => {
          if (draggedTab(event)) event.preventDefault()
        }}
        onDrop={(event) => {
          const over = (event.target as Element).closest<HTMLElement>('[data-tab-index]')
          drop(event, { kind: 'stack', stack: stack.id, index: over ? Number(over.dataset.tabIndex) : undefined })
        }}
      >
        {stack.tabs.map((tab, index) => (
          <TabHandle key={tab.id} ctx={ctx} area={area} tab={tab} index={index} selected={tab.id === stack.active} />
        ))}
        <span className="topos-tabbar-spacer" />
        {firstOfDock && (
          <IconButton
            icon={area === 'left' ? 'sidebarLeft' : area === 'right' ? 'sidebarRight' : 'sidebarBottom'}
            size="sm"
            label={t(`core.layout.collapse.${area}`)}
            onClick={() => ctx.workspace.setDock(area, { collapsed: true })}
          />
        )}
      </div>
      <div
        className="topos-stack-body"
        onDragOver={(event) => {
          if (!draggedTab(event)) return
          event.preventDefault()
          setZone(zoneAt(event))
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setZone(null)
        }}
        onDrop={(event) => {
          const at = zoneAt(event)
          drop(event, at === 'center' ? { kind: 'stack', stack: stack.id } : { kind: 'split', stack: stack.id, side: at })
        }}
      >
        {stack.tabs.map((tab) => (
          <PageShell key={tab.id} ctx={ctx} tab={tab} area={area} active={tab.id === stack.active} />
        ))}
        {stack.tabs.length === 0 && area === 'stage' && <Welcome />}
        {zone && <div className="topos-drop-indicator" data-zone={zone} />}
      </div>
    </div>
  )
}

function TabHandle({ ctx, area, tab, index, selected }: { ctx: Context; area: Area; tab: TabState; index: number; selected: boolean }) {
  const t = useT(ctx)
  const state = useDescriptor(ctx, tab.address)
  const title = titleOf(state, tab.address)
  const icon = state.status === 'ready' ? state.descriptor.icon : 'file'
  const common = {
    draggable: true,
    'data-tab-index': index,
    'data-address': tab.address,
    'data-active': selected || undefined,
    onDragStart: (event: DragEvent<HTMLElement>) => {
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
        actions={
          <>
            <IconButton icon="pin" size="sm" label={t('core.float.pin')} onClick={() => ctx.workspace.pinFloat(float.id)} />
            <IconButton icon="close" size="sm" label={t('core.float.close')} onClick={() => ctx.workspace.closeFloat(float.id)} />
          </>
        }
      />
    </div>
  )
}
