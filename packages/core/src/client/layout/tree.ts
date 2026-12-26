/**
 * The layout tree as plain data, and every change to it as a function from
 * one layout to the next. Nothing here renders or saves; the workspace
 * service (`ctx.workspace`) holds the current layout and calls these.
 *
 * A window has a stage in the middle and three edges, left, right and
 * bottom, that things can be docked to. Each of the four areas is a tree:
 * a split divides its space among its children along one direction, and a
 * leaf is a stack of tabs of which one is shown. A tab shows one address.
 */

/** Where a tab was before it navigated elsewhere, for going back. */
export interface HistoryEntry {
  address: string
  /** The view state it had, so going back restores the position. */
  state?: unknown
}

export interface TabState {
  /** Unique in the layout, stable for the tab's lifetime. */
  id: string
  /** The address shown, normalized. */
  address: string
  back: HistoryEntry[]
  forward: HistoryEntry[]
  /**
   * Counts navigations. A page view lives for one visit: going to another
   * address (or back) starts a new one, while a rename keeps the visit and
   * the view, which follows the new address.
   */
  visit: number
}

export interface StackNode {
  kind: 'stack'
  id: string
  tabs: TabState[]
  /** The tab shown; null only when the stack is empty. */
  active: string | null
}

export interface SplitNode {
  kind: 'split'
  id: string
  /** `row` puts children side by side, `column` one above the other. */
  direction: 'row' | 'column'
  children: LayoutNode[]
  /** Relative sizes of the children, same length; any positive numbers. */
  sizes: number[]
}

export type LayoutNode = StackNode | SplitNode

export type Edge = 'left' | 'right' | 'bottom'
export type Area = 'stage' | Edge
export const EDGES: readonly Edge[] = ['left', 'right', 'bottom']
export const AREAS: readonly Area[] = ['stage', ...EDGES]

export interface Dock {
  root: LayoutNode
  /** Width (left, right) or height (bottom) in pixels. */
  size: number
  collapsed: boolean
}

export interface LayoutState {
  version: 3
  stage: LayoutNode
  docks: Record<Edge, Dock>
  /**
   * The stage tab focused most recently: the "current note" that views
   * without an `of` follow. Clicking in a dock does not change it.
   */
  current: string | null
  /** The stack focused most recently, in any area. */
  focused: string | null
}

/** Where a dragged tab is dropped. */
export type Drop =
  /** Into a stack, before the tab at `index` (default: at the end). */
  | { kind: 'stack'; stack: string; index?: number }
  /** Beside a stack, splitting its space. */
  | { kind: 'split'; stack: string; side: 'left' | 'right' | 'top' | 'bottom' }
  /** Onto an edge: into its dock, which opens if collapsed. */
  | { kind: 'edge'; edge: Edge }

/** Makes ids unique within a layout. */
export type Ids = () => string

export function stack(id: string, tabs: TabState[] = [], active?: string | null): StackNode {
  return { kind: 'stack', id, tabs, active: active ?? tabs[0]?.id ?? null }
}

export function tab(id: string, address: string): TabState {
  return { id, address, back: [], forward: [], visit: 0 }
}

/** Every stack under `node`, in order. */
export function stacksOf(node: LayoutNode): StackNode[] {
  return node.kind === 'stack' ? [node] : node.children.flatMap(stacksOf)
}

export function rootOf(layout: LayoutState, area: Area): LayoutNode {
  return area === 'stage' ? layout.stage : layout.docks[area].root
}

function withRoot(layout: LayoutState, area: Area, root: LayoutNode): LayoutState {
  if (rootOf(layout, area) === root) return layout
  return area === 'stage' ? { ...layout, stage: root } : { ...layout, docks: { ...layout.docks, [area]: { ...layout.docks[area], root } } }
}

/** Every tab, with where it is. */
export function allTabs(layout: LayoutState): { area: Area; stack: StackNode; tab: TabState }[] {
  return AREAS.flatMap((area) => stacksOf(rootOf(layout, area)).flatMap((stack) => stack.tabs.map((tab) => ({ area, stack, tab }))))
}

/** The address of the current stage tab, if any. */
export function currentAddress(layout: LayoutState): string | undefined {
  return layout.current ? locateTab(layout, layout.current)?.tab.address : undefined
}

export function locateTab(layout: LayoutState, tabId: string): { area: Area; stack: StackNode; tab: TabState } | undefined {
  return allTabs(layout).find((entry) => entry.tab.id === tabId)
}

export function locateStack(layout: LayoutState, stackId: string): { area: Area; stack: StackNode } | undefined {
  for (const area of AREAS) {
    const found = stacksOf(rootOf(layout, area)).find((stack) => stack.id === stackId)
    if (found) return { area, stack: found }
  }
  return undefined
}

/** Replace nodes bottom-up: `fn` sees each node after its children were replaced. */
function mapTree(node: LayoutNode, fn: (node: LayoutNode) => LayoutNode): LayoutNode {
  if (node.kind === 'stack') return fn(node)
  const children = node.children.map((child) => mapTree(child, fn))
  return fn(children.every((child, i) => child === node.children[i]) ? node : { ...node, children })
}

function mapAllTrees(layout: LayoutState, fn: (node: LayoutNode) => LayoutNode): LayoutState {
  return AREAS.reduce((next, area) => withRoot(next, area, mapTree(rootOf(next, area), fn)), layout)
}

/** Change one stack wherever it is. */
export function updateStack(layout: LayoutState, stackId: string, fn: (stack: StackNode) => StackNode): LayoutState {
  return mapAllTrees(layout, (node) => (node.kind === 'stack' && node.id === stackId ? fn(node) : node))
}

/** Change one tab wherever it is. */
export function updateTab(layout: LayoutState, tabId: string, fn: (tab: TabState) => TabState): LayoutState {
  const found = locateTab(layout, tabId)
  if (!found) return layout
  return updateStack(layout, found.stack.id, (stack) => ({ ...stack, tabs: stack.tabs.map((tab) => (tab.id === tabId ? fn(tab) : tab)) }))
}

/**
 * Tidy a tree after tabs left it: empty stacks inside splits go, a split
 * with one child becomes that child, and a split inside a split of the same
 * direction merges into it. The root always stays, as an empty stack if
 * nothing is left.
 */
export function normalize(node: LayoutNode, ids: Ids): LayoutNode {
  if (node.kind === 'stack') return node
  const children: LayoutNode[] = []
  const sizes: number[] = []
  node.children.forEach((child, i) => {
    const tidy = normalize(child, ids)
    const size = node.sizes[i] ?? 1
    if (tidy.kind === 'stack' && tidy.tabs.length === 0) return
    if (tidy.kind === 'split' && tidy.direction === node.direction) {
      const total = tidy.sizes.reduce((a, b) => a + b, 0) || 1
      tidy.children.forEach((grandchild, j) => {
        children.push(grandchild)
        sizes.push((size * (tidy.sizes[j] ?? 1)) / total)
      })
      return
    }
    children.push(tidy)
    sizes.push(size)
  })
  if (children.length === 0) return stack(ids())
  if (children.length === 1) return children[0]!
  const unchanged = children.length === node.children.length && children.every((child, i) => child === node.children[i])
  return unchanged ? node : { ...node, children, sizes }
}

function normalizeAll(layout: LayoutState, ids: Ids): LayoutState {
  return AREAS.reduce((next, area) => withRoot(next, area, normalize(rootOf(next, area), ids)), layout)
}

/** Show a tab in its stack, and remember it as focused: in the stage it becomes the current tab. */
export function activateTab(layout: LayoutState, tabId: string): LayoutState {
  const found = locateTab(layout, tabId)
  if (!found) return layout
  const current = found.area === 'stage' ? tabId : layout.current
  if (found.stack.active === tabId && layout.focused === found.stack.id && layout.current === current) return layout
  const next = updateStack(layout, found.stack.id, (stack) => (stack.active === tabId ? stack : { ...stack, active: tabId }))
  return {
    ...next,
    focused: found.stack.id,
    current,
  }
}

/** Put a tab into a stack and show it. */
export function insertTab(layout: LayoutState, stackId: string, tab: TabState, index?: number): LayoutState {
  const next = updateStack(layout, stackId, (stack) => {
    const tabs = [...stack.tabs]
    tabs.splice(index ?? tabs.length, 0, tab)
    return { ...stack, tabs }
  })
  return activateTab(next, tab.id)
}

/** Take a tab out of its stack without tidying, picking the neighbour to show. */
function detachTab(layout: LayoutState, tabId: string): LayoutState {
  const found = locateTab(layout, tabId)
  if (!found) return layout
  const next = updateStack(layout, found.stack.id, (stack) => {
    const index = stack.tabs.findIndex((tab) => tab.id === tabId)
    const tabs = stack.tabs.filter((tab) => tab.id !== tabId)
    const active = stack.active === tabId ? (tabs[Math.min(index, tabs.length - 1)]?.id ?? null) : stack.active
    return { ...stack, tabs, active }
  })
  return next
}

/** After the current tab left the stage, the next current tab: the one shown in the focused stage stack, else any. */
function repairCurrent(layout: LayoutState): LayoutState {
  const stageTabs = stacksOf(layout.stage).flatMap((stack) => stack.tabs)
  let { current, focused } = layout
  if (!current || !stageTabs.some((tab) => tab.id === current)) {
    const stacks = stacksOf(layout.stage)
    const preferred = stacks.find((stack) => stack.id === focused && stack.active) ?? stacks.find((stack) => stack.active)
    current = preferred?.active ?? null
  }
  if (focused && !locateStack(layout, focused))
    focused = locateTab(layout, current ?? '')?.stack.id ?? stacksOf(layout.stage)[0]?.id ?? null
  return current === layout.current && focused === layout.focused ? layout : { ...layout, current, focused }
}

export function removeTab(layout: LayoutState, tabId: string, ids: Ids): LayoutState {
  if (!locateTab(layout, tabId)) return layout
  return repairCurrent(normalizeAll(detachTab(layout, tabId), ids))
}

/** Move a tab to where it was dropped. */
export function moveTab(layout: LayoutState, tabId: string, drop: Drop, ids: Ids): LayoutState {
  const found = locateTab(layout, tabId)
  if (!found) return layout
  const moving = found.tab
  let next = detachTab(layout, tabId)
  switch (drop.kind) {
    case 'stack': {
      if (!locateStack(next, drop.stack)) return layout
      let index = drop.index
      // Moving within a stack: the index counted the tab itself.
      if (index !== undefined && drop.stack === found.stack.id) {
        const from = found.stack.tabs.findIndex((tab) => tab.id === tabId)
        if (from < index) index--
      }
      next = insertTab(next, drop.stack, moving, index)
      break
    }
    case 'split': {
      const target = locateStack(next, drop.stack)
      if (!target) return layout
      const fresh = stack(ids(), [moving])
      const direction = drop.side === 'left' || drop.side === 'right' ? 'row' : 'column'
      const first = drop.side === 'left' || drop.side === 'top'
      next = mapAllTrees(next, (node) =>
        node.kind === 'stack' && node.id === drop.stack
          ? { kind: 'split', id: ids(), direction, children: first ? [fresh, node] : [node, fresh], sizes: [1, 1] }
          : node,
      )
      next = activateTab(next, moving.id)
      break
    }
    case 'edge': {
      const dock = next.docks[drop.edge]
      const into = stacksOf(dock.root).find((stack) => stack.id === next.focused) ?? stacksOf(dock.root)[0]!
      next = { ...next, docks: { ...next.docks, [drop.edge]: { ...dock, collapsed: false } } }
      next = insertTab(next, into.id, moving)
      break
    }
  }
  return repairCurrent(normalizeAll(next, ids))
}

/** Set the relative sizes of a split's children. */
export function resizeSplit(layout: LayoutState, splitId: string, sizes: number[]): LayoutState {
  return mapAllTrees(layout, (node) =>
    node.kind === 'split' && node.id === splitId && sizes.length === node.children.length && sizes.every((size) => size > 0)
      ? { ...node, sizes }
      : node,
  )
}

export function updateDock(layout: LayoutState, edge: Edge, patch: Partial<Omit<Dock, 'root'>>): LayoutState {
  return { ...layout, docks: { ...layout.docks, [edge]: { ...layout.docks[edge], ...patch } } }
}

/** Show `address` in a tab, remembering where it was so `back` returns there. */
/** How many steps back a tab remembers; older ones are dropped, with their view states. */
export const MAX_HISTORY = 50

export function navigateTab(tabState: TabState, address: string, state: unknown): TabState {
  if (tabState.address === address) return tabState
  return {
    ...tabState,
    address,
    back: [...tabState.back, { address: tabState.address, state }].slice(-MAX_HISTORY),
    forward: [],
    visit: tabState.visit + 1,
  }
}

/** Go back (`-1`) or forward (`1`) in a tab's history; returns the state saved for the entry reached. */
export function stepHistory(tabState: TabState, direction: -1 | 1, state: unknown): { tab: TabState; state: unknown } | undefined {
  const from = direction < 0 ? tabState.back : tabState.forward
  const entry = from[from.length - 1]
  if (!entry) return undefined
  const here = { address: tabState.address, state }
  const rest = from.slice(0, -1)
  return {
    tab: {
      ...tabState,
      address: entry.address,
      back: direction < 0 ? rest : [...tabState.back, here],
      forward: direction < 0 ? [...tabState.forward, here] : rest,
      visit: tabState.visit + 1,
    },
    state: entry.state,
  }
}
