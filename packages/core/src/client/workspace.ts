import { Service, type Context } from '@topos/cordis'
import { isToposError, isWithin, type FsChange } from '../shared/index.ts'
import type { DisplayMode, Location, RevealRequest } from './registries.ts'
import { Observable } from './store.ts'

declare module '@topos/cordis' {
  interface Context {
    workspace: Workspace
  }
}

export interface TabState {
  /** Stable identity of the tab, unique within the layout. */
  id: string
  path: string
  mode: DisplayMode
  /** What the tab's view saved through `onStateChange`. */
  viewState?: unknown
}

/**
 * The serialized workspace. Version 1 holds a single tab group; split panes
 * will add groups in a later version, and `restore` will read this one as a
 * layout with one group.
 */
export interface WorkspaceLayout {
  version: 1
  tabs: TabState[]
  active: string | null
}

export interface WorkspaceConfig {
  /**
   * Which kind of client this is (`desktop`, `web`). Each kind keeps its own
   * layout, in `.topos/workspace/<kind>.json`, like Obsidian keeps one for
   * desktop and one for mobile.
   */
  clientKind: string
  /** Delay before a changed layout is written, in milliseconds. Default 500. */
  saveDelay?: number
}

const EMPTY: WorkspaceLayout = { version: 1, tabs: [], active: null }

/**
 * Open files and their view states (`ctx.workspace`).
 *
 * The tab list is observable (`layout`); view states are not, because views
 * report them on every scroll and cursor move and nothing renders from them.
 * Both are written to the vault after a short delay and read back on start,
 * so a restart reopens the same tabs at the same positions.
 */
export class Workspace extends Service {
  static inject = ['fs']

  readonly layout = new Observable<WorkspaceLayout>(EMPTY)
  private viewStates = new Map<string, unknown>()
  private saveTimer?: ReturnType<typeof setTimeout>
  private nextId = 1

  constructor(
    ctx: Context,
    private config: WorkspaceConfig,
  ) {
    super(ctx, 'workspace')
    ctx.on('fs/changed', (changes) => this.followChanges(changes))
  }

  get file(): string {
    return `.topos/workspace/${this.config.clientKind}.json`
  }

  async *[Service.init]() {
    await this.load()
    yield () => this.flush()
  }

  /** The active tab, if any. */
  activeTab(): TabState | undefined {
    const { tabs, active } = this.layout.getSnapshot()
    return tabs.find((tab) => tab.id === active)
  }

  /**
   * Show `path`: activate its tab if it is open, else open a new tab after
   * the active one. With a `location`, the view scrolls to it.
   */
  open(path: string, mode: DisplayMode = 'page', location?: Location): void {
    const layout = this.layout.getSnapshot()
    const existing = layout.tabs.find((tab) => tab.path === path && tab.mode === mode)
    let id: string
    if (existing) {
      id = existing.id
      this.update({ ...layout, active: id })
    } else {
      const tab: TabState = { id: this.newId(layout), path, mode }
      id = tab.id
      const index = layout.tabs.findIndex((t) => t.id === layout.active)
      const tabs = [...layout.tabs]
      tabs.splice(index + 1, 0, tab)
      this.update({ ...layout, tabs, active: tab.id })
    }
    if (location) this.reveals.set(new Map(this.reveals.getSnapshot()).set(id, { ...location, seq: ++this.revealSeq }))
  }

  /** The latest place each tab was asked to show (see `ViewProps.reveal`). */
  readonly reveals = new Observable<ReadonlyMap<string, RevealRequest>>(new Map())
  private revealSeq = 0

  activate(id: string): void {
    const layout = this.layout.getSnapshot()
    if (layout.tabs.some((tab) => tab.id === id)) this.update({ ...layout, active: id })
  }

  close(id: string): void {
    const layout = this.layout.getSnapshot()
    const index = layout.tabs.findIndex((tab) => tab.id === id)
    if (index < 0) return
    const tabs = layout.tabs.filter((tab) => tab.id !== id)
    this.viewStates.delete(id)
    if (this.reveals.getSnapshot().has(id)) {
      const reveals = new Map(this.reveals.getSnapshot())
      reveals.delete(id)
      this.reveals.set(reveals)
    }
    const active = layout.active === id ? (tabs[Math.min(index, tabs.length - 1)]?.id ?? null) : layout.active
    this.update({ ...layout, tabs, active })
  }

  /** The view state last saved for a tab. */
  viewState(id: string): unknown {
    return this.viewStates.get(id)
  }

  /** Save a tab's view state; persisted with the layout. */
  setViewState(id: string, state: unknown): void {
    this.viewStates.set(id, state)
    this.scheduleSave()
  }

  /** The layout with every view state folded in: what `restore` takes back. */
  serialize(): WorkspaceLayout {
    const layout = this.layout.getSnapshot()
    return {
      ...layout,
      tabs: layout.tabs.map((tab) => {
        const viewState = this.viewStates.get(tab.id)
        return viewState === undefined
          ? { id: tab.id, path: tab.path, mode: tab.mode }
          : { id: tab.id, path: tab.path, mode: tab.mode, viewState }
      }),
    }
  }

  /** Replace the workspace with a serialized layout. Malformed entries are dropped. */
  restore(value: unknown): void {
    const layout = parseLayout(value)
    this.viewStates = new Map(layout.tabs.filter((tab) => tab.viewState !== undefined).map((tab) => [tab.id, tab.viewState]))
    this.layout.set({ ...layout, tabs: layout.tabs.map(({ viewState: _, ...tab }) => tab) })
  }

  /** Write the layout now instead of after the delay. */
  async flush(): Promise<void> {
    if (this.saveTimer === undefined) return
    clearTimeout(this.saveTimer)
    this.saveTimer = undefined
    await this.save()
  }

  private async load(): Promise<void> {
    try {
      const bytes = await this.ctx.fs.read(this.file)
      this.restore(JSON.parse(new TextDecoder().decode(bytes)))
    } catch (error) {
      if (!isToposError(error, 'NOT_FOUND')) this.ctx.logger('workspace').warn('ignored an unreadable layout: %s', error)
    }
  }

  private async save(): Promise<void> {
    try {
      const text = JSON.stringify(this.serialize(), null, 2) + '\n'
      await this.ctx.fs.write(this.file, new TextEncoder().encode(text))
    } catch (error) {
      this.ctx.logger('workspace').warn('could not save the layout: %s', error)
    }
  }

  private update(layout: WorkspaceLayout): void {
    this.layout.set(layout)
    this.scheduleSave()
  }

  private scheduleSave(): void {
    clearTimeout(this.saveTimer)
    this.saveTimer = setTimeout(() => {
      this.saveTimer = undefined
      void this.save()
    }, this.config.saveDelay ?? 500)
  }

  private newId(layout: WorkspaceLayout): string {
    const taken = new Set(layout.tabs.map((tab) => tab.id))
    let id: string
    do id = `tab-${this.nextId++}`
    while (taken.has(id))
    return id
  }

  /** Keep tabs on their files: follow renames, close tabs whose file was deleted. */
  private followChanges(changes: FsChange[]): void {
    let layout = this.layout.getSnapshot()
    for (const change of changes) {
      if (change.kind === 'rename' && change.oldPath !== undefined) {
        const from = change.oldPath
        layout = {
          ...layout,
          tabs: layout.tabs.map((tab) => (isWithin(tab.path, from) ? { ...tab, path: change.path + tab.path.slice(from.length) } : tab)),
        }
      } else if (change.kind === 'delete') {
        const removed = layout.tabs.filter((tab) => isWithin(tab.path, change.path))
        for (const tab of removed) {
          this.layout.set(layout)
          this.close(tab.id)
          layout = this.layout.getSnapshot()
        }
      }
    }
    if (layout !== this.layout.getSnapshot()) this.update(layout)
  }
}

function parseLayout(value: unknown): WorkspaceLayout {
  if (typeof value !== 'object' || value === null || (value as { version?: unknown }).version !== 1) return EMPTY
  const raw = value as { tabs?: unknown; active?: unknown }
  const tabs: TabState[] = []
  const seen = new Set<string>()
  for (const item of Array.isArray(raw.tabs) ? raw.tabs : []) {
    if (typeof item !== 'object' || item === null) continue
    const { id, path, mode, viewState } = item as Record<string, unknown>
    if (typeof id !== 'string' || typeof path !== 'string' || (mode !== 'page' && mode !== 'card') || seen.has(id)) continue
    seen.add(id)
    tabs.push(viewState === undefined ? { id, path, mode } : { id, path, mode, viewState })
  }
  const active = typeof raw.active === 'string' && seen.has(raw.active) ? raw.active : (tabs[0]?.id ?? null)
  return { version: 1, tabs, active }
}
