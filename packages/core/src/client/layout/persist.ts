import { isToposError, normalizeAddress, parseAddress } from '../../shared/index.ts'
import { EDGES, type Dock, type Edge, type HistoryEntry, type LayoutNode, type LayoutState, type TabState } from './tree.ts'

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/** An address as saved, normalized; undefined when it is not one. */
function address(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  try {
    return normalizeAddress(value)
  } catch (error) {
    if (isToposError(error, 'INVALID_ADDRESS')) return undefined
    throw error
  }
}

/** Whether a saved address leads to the settings, which have a place of their own and are no longer kept in tabs. */
export function isSettings(saved: string): boolean {
  const target = parseAddress(saved)
  return target.scheme === 'topos' && target.type === 'settings'
}

function history(value: unknown): HistoryEntry[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((item) => {
    const saved = isObject(item) ? address(item.address) : undefined
    return saved === undefined || isSettings(saved)
      ? []
      : [item.state === undefined ? { address: saved } : { address: saved, state: item.state }]
  })
}

/**
 * Read a saved layout, or null when it is not one this version writes. Every
 * id must be unique; a tab with an unreadable address is dropped, and a tree
 * that is malformed anywhere makes the whole layout unreadable, since half a
 * layout is worse than the default one.
 */
export function parseLayout(value: unknown): { layout: LayoutState; states: Record<string, unknown> } | null {
  if (!isObject(value) || value.version !== 3 || !isObject(value.docks)) return null
  const seen = new Set<string>()
  const fresh = (id: unknown): id is string => typeof id === 'string' && id !== '' && !seen.has(id) && (seen.add(id), true)

  const node = (raw: unknown): LayoutNode | null => {
    if (!isObject(raw) || !fresh(raw.id)) return null
    if (raw.kind === 'stack' && Array.isArray(raw.tabs)) {
      const tabs: TabState[] = []
      for (const item of raw.tabs) {
        if (!isObject(item) || !fresh(item.id)) return null
        const saved = address(item.address)
        if (saved === undefined) continue
        tabs.push({ id: item.id, address: saved, back: history(item.back), forward: history(item.forward), visit: 0 })
      }
      const active = tabs.some((tab) => tab.id === raw.active) ? (raw.active as string) : (tabs[0]?.id ?? null)
      return { kind: 'stack', id: raw.id, tabs, active }
    }
    if (
      raw.kind === 'split' &&
      (raw.direction === 'row' || raw.direction === 'column') &&
      Array.isArray(raw.children) &&
      Array.isArray(raw.sizes)
    ) {
      if (raw.children.length < 2 || raw.sizes.length !== raw.children.length) return null
      if (!raw.sizes.every((size) => typeof size === 'number' && size > 0 && Number.isFinite(size))) return null
      const children: LayoutNode[] = []
      for (const child of raw.children) {
        const parsed = node(child)
        if (!parsed) return null
        children.push(parsed)
      }
      return { kind: 'split', id: raw.id, direction: raw.direction, children, sizes: raw.sizes as number[] }
    }
    return null
  }

  const stage = node(value.stage)
  if (!stage) return null
  const docks = {} as Record<Edge, Dock>
  for (const edge of EDGES) {
    const raw = value.docks[edge]
    if (!isObject(raw) || typeof raw.size !== 'number' || !(raw.size > 0) || typeof raw.collapsed !== 'boolean') return null
    const root = node(raw.root)
    if (!root) return null
    docks[edge] = { root, size: raw.size, collapsed: raw.collapsed }
  }
  const layout: LayoutState = { version: 3, stage, docks, current: null, focused: null }
  const tabIds = new Set<string>()
  const stackIds = new Set<string>()
  const collect = (n: LayoutNode): void => {
    if (n.kind === 'split') return n.children.forEach(collect)
    stackIds.add(n.id)
    if (n === stage || isStageStack(stage, n)) n.tabs.forEach((tab) => tabIds.add(tab.id))
  }
  ;[stage, ...EDGES.map((edge) => docks[edge].root)].forEach(collect)
  layout.current = typeof value.current === 'string' && tabIds.has(value.current) ? value.current : null
  layout.focused = typeof value.focused === 'string' && stackIds.has(value.focused) ? value.focused : null
  const states = isObject(value.states) ? value.states : {}
  return { layout, states }
}

function isStageStack(stage: LayoutNode, stack: LayoutNode): boolean {
  if (stage === stack) return true
  return stage.kind === 'split' && stage.children.some((child) => isStageStack(child, stack))
}
