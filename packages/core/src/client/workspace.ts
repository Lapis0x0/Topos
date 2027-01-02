import type { IconSource } from '@topos/ui'
import { Service, type Context } from '@topos/cordis'
import {
  addressWithin,
  formatAddress,
  isToposError,
  normalizeAddress,
  parseAddress,
  renameInAddress,
  SUBJECT_PARAM,
  type FsChange,
} from '../shared/index.ts'
import type { Location, RevealRequest } from './framework/views.ts'
import * as tree from './layout/tree.ts'
import { isSettings, parseLayout } from './layout/persist.ts'
import { Observable } from './store.ts'
import type { Area, Drop, Dock, Edge, LayoutState, TabState } from './layout/tree.ts'

declare module '@topos/cordis' {
  interface Context {
    workspace: Workspace
  }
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
  /**
   * For a page that shows no tabs, the desktop app's settings window: where
   * what is opened there goes instead. The saved layout is the other page's,
   * and is neither read nor written.
   */
  openIn?: (address: string) => void
}

export interface OpenOptions {
  /** Open a new tab after the current one instead of showing the address in the current tab. */
  newTab?: boolean
  /** With `newTab`: after the last tab of the stack rather than after the current one. */
  last?: boolean
  /** Scroll to this place once open. */
  reveal?: Location
}

/** One way to show a page. */
export interface PageMode {
  id: string
  icon: IconSource
  label: string
}

export interface PageModes {
  choices: readonly PageMode[]
  /** The two its header button goes between; the first is how a page starts. */
  main: readonly [string, string]
}

interface TabModes {
  /** Absent while the tab shows a page without modes. */
  offer?: PageModes
  current: string
}

/** Where a page's header button leads from `current`. */
export function otherMode({ choices, main }: PageModes, current: string): PageMode {
  const id = current === main[1] ? main[0] : main[1]
  return choices.find((choice) => choice.id === id)!
}

/** A stack floating above the layout, outside the tree: a preview, at card size. */
export interface FloatState {
  id: string
  address: string
  /** Where its top left corner is, in window pixels. */
  x: number
  y: number
  /** The top of what it previews (a link), so it can open above that when there is no room below. */
  above?: number
  /** Whether it stays after the pointer leaves: set once the person clicks, scrolls or drags in it. */
  kept: boolean
}

interface ClosedTab {
  address: string
  stack: string
  area: Area
  index: number
}

/** The addresses of the default layout's docked views. */
export const DEFAULT_DOCKED = { files: '/', search: 'topos:search', note: 'topos:note' } as const

/** A tab with nothing in it yet: it offers ways to start, and what is opened takes its place. */
export const NEW_TAB = 'topos:new'

/**
 * The first layout of a vault: the file tree and search docked left, the
 * current note's outline and backlinks docked right on one page, a new tab
 * in the stage, and the bottom dock collapsed.
 */
export function defaultLayout(ids: () => string): LayoutState {
  const dock = (root: tree.LayoutNode, size: number, collapsed = false): Dock => ({ root, size, collapsed })
  const fresh = tree.tab(ids(), NEW_TAB)
  return {
    version: 3,
    stage: tree.stack(ids(), [fresh]),
    docks: {
      left: dock(tree.stack(ids(), [tree.tab(ids(), DEFAULT_DOCKED.files), tree.tab(ids(), DEFAULT_DOCKED.search)]), 260),
      right: dock(tree.stack(ids(), [tree.tab(ids(), DEFAULT_DOCKED.note)]), 280),
      bottom: dock(tree.stack(ids()), 220, true),
    },
    current: fresh.id,
    focused: null,
  }
}

const MAX_CLOSED = 20
const MAX_RECENT = 50

export type Side = 'left' | 'right'

/**
 * Where a side dock is now: beside the stage, floating over it for a while,
 * out of sight, or without any tabs. `collapsed` in the layout is what the
 * person chose; a window too narrow for the dock hides it without changing that.
 */
export type DockState = 'open' | 'float' | 'hidden' | 'none'
export type DockStates = Readonly<Record<Side, DockState>>

const isSide = (area: Area): area is Side => area === 'left' || area === 'right'

/**
 * The window's layout (`ctx.workspace`): the stage and the three docks as
 * trees of stacks of tabs, the floats above them, and what each tab's view
 * saved. Every change goes through a pure function of `layout/tree.ts`.
 *
 * The layout is observable; view states are not, because views report them
 * on every scroll and cursor move and nothing renders from them. Both are
 * written to the vault after a short delay and read back on start.
 */
export class Workspace extends Service {
  static inject = ['fs', 'addresses']

  readonly layout: Observable<LayoutState>
  readonly floats = new Observable<readonly FloatState[]>([])
  /**
   * The page shown in a dialog above the window, if any: a tab like any
   * other (history, view state, renames), held outside the layout tree and
   * not persisted. See `openModal`.
   */
  readonly modal = new Observable<TabState | null>(null)
  /** The latest place each tab was asked to show (see `PageViewProps.reveal`). */
  readonly reveals = new Observable<ReadonlyMap<string, RevealRequest>>(new Map())
  readonly docks = new Observable<DockStates>({ left: 'open', right: 'open' })
  /**
   * The 0-based line each tab's view has at the top of what is being read,
   * by tab id. Views report it while scrolling; an outline marks it.
   */
  readonly reading = new Observable<ReadonlyMap<string, number>>(new Map())
  /** The ways each tab's page can be shown, by tab id, for pages that have several (see `usePageMode`). */
  readonly modes = new Observable<ReadonlyMap<string, TabModes>>(new Map())
  /** Which side docks the window has room for beside the stage. */
  private room: Readonly<Record<Side, boolean>> = { left: true, right: true }
  private floating: Side | null = null
  private viewStates = new Map<string, unknown>()
  private closed: ClosedTab[] = []
  private visited: string[] = []
  private saveTimer?: ReturnType<typeof setTimeout>
  private nextId = 1
  private revealSeq = 0

  constructor(
    ctx: Context,
    private config: WorkspaceConfig,
  ) {
    super(ctx, 'workspace')
    this.layout = new Observable(defaultLayout(this.ids))
    // first in line, so whoever reads both on a change finds them in step
    this.layout.subscribe(() => this.placeDocks())
    this.placeDocks()
    ctx.on('fs/changed', (changes) => this.followChanges(changes))
    ctx.on('client/saving', () => this.flush())
  }

  /** Whether this page shows no tabs, only the page in `modal`. What is done once per vault is not its to do. */
  get tabless(): boolean {
    return this.config.openIn !== undefined
  }

  get file(): string {
    return `.topos/workspace/${this.config.clientKind}.json`
  }

  async *[Service.init]() {
    await this.load()
    yield () => this.flush()
  }

  /** The current tab: the stage tab focused most recently. */
  current(): TabState | undefined {
    const { current } = this.layout.getSnapshot()
    return current ? tree.locateTab(this.layout.getSnapshot(), current)?.tab : undefined
  }

  /**
   * Show an address. By default the current tab navigates to it, keeping
   * where it was in its history; with `newTab` it opens in a new tab after the
   * current one. A tab with nothing in it yet is taken over either way. Returns the tab's id.
   */
  open(address: string, options: OpenOptions = {}): string {
    if (this.openElsewhere(address)) return this.current()?.id ?? ''
    // going somewhere in the stage leaves the page shown in a dialog, and a dock floating over it
    this.closeModal()
    this.floatDock(null)
    const asked = this.current()
    const target = normalizeAddress(address)
    let layout = this.layout.getSnapshot()
    const current = this.current()
    let id: string
    if (current?.address === NEW_TAB && target !== NEW_TAB) {
      id = current.id
      // nothing was there to go back to
      layout = tree.updateTab(layout, id, (tab) => ({ ...tree.navigateTab(tab, target, undefined), back: tab.back }))
      layout = tree.activateTab(layout, id)
    } else if (current && !options.newTab) {
      id = current.id
      if (current.address !== target) {
        const saved = this.viewStates.get(id)
        this.viewStates.delete(id)
        layout = tree.updateTab(layout, id, (tab) => tree.navigateTab(tab, target, saved))
      }
      layout = tree.activateTab(layout, id)
    } else {
      const fresh = tree.tab(this.ids(), target)
      id = fresh.id
      const place = current ? tree.locateTab(layout, current.id)! : undefined
      const stack = place?.stack ?? this.stageStack(layout)
      const index = place && !options.last ? place.stack.tabs.findIndex((tab) => tab.id === current!.id) + 1 : undefined
      layout = tree.insertTab(layout, stack.id, fresh, index)
    }
    // what was asked of the page the tab leaves is not asked of the next
    if (asked?.id === id && asked.address !== target) this.forgetReveal(id)
    this.update(layout)
    if (options.reveal) this.reveal(id, options.reveal)
    return id
  }

  /** Show what is never a tab here in the place it has. Returns whether `address` was such. */
  private openElsewhere(address: string): boolean {
    const target = parseAddress(address)
    const open = this.ctx.addresses.openerOf(target)
    if (open) open(target)
    else this.config.openIn?.(normalizeAddress(address))
    return open !== undefined || this.tabless
  }

  /**
   * Show an address beside the current tab: in the stage's next stack if there
   * is one, in its front tab, else in a new stack to the right. Returns the
   * tab's id.
   */
  openBeside(address: string): string {
    if (this.openElsewhere(address)) return this.current()?.id ?? ''
    const layout = this.layout.getSnapshot()
    const stacks = tree.stacksOf(layout.stage)
    const current = this.current()
    const here = current && tree.locateTab(layout, current.id)!.stack
    if (!here || current.address === NEW_TAB) return this.open(address)
    const other = stacks[stacks.findIndex((stack) => stack.id === here.id) + 1] ?? stacks.find((stack) => stack.id !== here.id)
    if (other?.active) {
      this.activate(other.active)
      return this.open(address)
    }
    const tab = tree.tab(this.ids(), normalizeAddress(address))
    this.closeModal()
    this.update(
      tree.activateTab(
        tree.moveTab(tree.insertTab(layout, here.id, tab), tab.id, { kind: 'split', stack: here.id, side: 'right' }, this.ids),
        tab.id,
      ),
    )
    // the note left behind stays in front of its own stack
    return tab.id
  }

  /** Show the tab holding exactly `address` wherever it is, opening its dock; else open it in a new tab. */
  show(address: string): string {
    const target = normalizeAddress(address)
    const layout = this.layout.getSnapshot()
    const found = tree.allTabs(layout).find((entry) => entry.tab.address === target)
    if (!found) return this.open(target, { newTab: true })
    const next = tree.activateTab(layout, found.tab.id)
    this.bringOut(next, found.area)
    return found.tab.id
  }

  /** Show a tab in its stack and make it the focused one. */
  activate(tabId: string): void {
    this.update(tree.activateTab(this.layout.getSnapshot(), tabId))
  }

  close(tabId: string): void {
    const layout = this.layout.getSnapshot()
    const found = tree.locateTab(layout, tabId)
    if (!found) return
    const index = found.stack.tabs.findIndex((tab) => tab.id === tabId)
    if (found.tab.address !== NEW_TAB)
      this.closed = [
        ...this.closed.slice(-(MAX_CLOSED - 1)),
        { address: found.tab.address, stack: found.stack.id, area: found.area, index },
      ]
    this.forget(tabId)
    this.update(tree.removeTab(layout, tabId, this.ids))
  }

  /** Reopen the tab closed most recently, where it was if its stack is still there. Returns whether there was one. */
  reopenClosed(): boolean {
    const last = this.closed.pop()
    if (!last) return false
    let layout = this.layout.getSnapshot()
    const fresh = tree.tab(this.ids(), last.address)
    const stack = tree.locateStack(layout, last.stack)?.stack ?? tree.stacksOf(tree.rootOf(layout, last.area))[0]!
    layout = tree.insertTab(layout, stack.id, fresh, Math.min(last.index, stack.tabs.length))
    // it takes the place of a new tab that was only there because nothing else was
    const [only] = stack.tabs
    if (stack.tabs.length === 1 && only!.address === NEW_TAB) layout = tree.removeTab(layout, only!.id, this.ids)
    this.bringOut(layout, last.area)
    return true
  }

  back(tabId: string): void {
    this.step(tabId, -1)
  }

  forward(tabId: string): void {
    this.step(tabId, 1)
  }

  /** Move a tab to where it was dropped: into a stack, beside one, or onto an edge. */
  move(tabId: string, drop: Drop): void {
    // its view may be mounted anew, and is not to be sent there again
    this.forgetReveal(tabId)
    const next = tree.moveTab(this.layout.getSnapshot(), tabId, drop, this.ids)
    if (drop.kind === 'edge') this.bringOut(next, drop.edge)
    else this.update(next)
  }

  resize(splitId: string, sizes: number[]): void {
    this.update(tree.resizeSplit(this.layout.getSnapshot(), splitId, sizes))
  }

  setDock(edge: Edge, patch: Partial<Omit<Dock, 'root'>>): void {
    this.update(tree.updateDock(this.layout.getSnapshot(), edge, patch))
  }

  /** Show or hide a dock. A side dock the window has no room for comes out over the stage instead. */
  toggleDock(edge: Edge): void {
    if (isSide(edge) && !this.room[edge]) return this.floatDock(this.floating === edge ? null : edge)
    this.floatDock(null)
    this.setDock(edge, { collapsed: !this.layout.getSnapshot().docks[edge].collapsed })
  }

  /** Let a hidden side dock float over the stage, or none. */
  floatDock(side: Side | null): void {
    if (side === this.floating) return
    this.floating = side
    this.placeDocks()
  }

  /** Which side docks fit beside the stage at the window's width. */
  setRoom(room: Readonly<Record<Side, boolean>>): void {
    if (room.left === this.room.left && room.right === this.room.right) return
    this.room = room
    this.placeDocks()
  }

  /** Report the line a tab's view has at the top of what is being read. */
  setReading(tabId: string, line: number): void {
    const reading = this.reading.getSnapshot()
    if (reading.get(tabId) !== line) this.reading.set(new Map(reading).set(tabId, line))
  }

  /** What a tab's page offers, or undefined when it goes. The mode stays with the tab: the next page that has it starts in it. */
  offerModes(tabId: string, offer: PageModes | undefined, start: string): void {
    const modes = this.modes.getSnapshot()
    this.modes.set(new Map(modes).set(tabId, { offer, current: modes.get(tabId)?.current ?? start }))
  }

  /** Show a tab's page in another of its modes. */
  setMode(tabId: string, mode: string): void {
    const modes = this.modes.getSnapshot()
    const now = modes.get(tabId)
    if (now?.offer?.choices.some((choice) => choice.id === mode)) this.modes.set(new Map(modes).set(tabId, { ...now, current: mode }))
  }

  /** Go between the two main modes of a tab's page. */
  toggleMode(tabId: string): void {
    const now = this.modes.getSnapshot().get(tabId)
    if (now?.offer) this.setMode(tabId, otherMode(now.offer, now.current).id)
  }

  /** Change the layout and have the dock of `area` in sight. */
  private bringOut(layout: LayoutState, area: Area): void {
    this.update(area === 'stage' ? layout : tree.updateDock(layout, area, { collapsed: false }))
    if (isSide(area) && !this.room[area]) this.floatDock(area)
  }

  private placeDocks(): void {
    const { docks } = this.layout.getSnapshot()
    const stateOf = (side: Side): DockState => {
      if (tree.stacksOf(docks[side].root).every((stack) => stack.tabs.length === 0)) return 'none'
      if (!docks[side].collapsed && this.room[side]) return 'open'
      return this.floating === side ? 'float' : 'hidden'
    }
    const next = { left: stateOf('left'), right: stateOf('right') }
    const now = this.docks.getSnapshot()
    if (next.left !== now.left || next.right !== now.right) this.docks.set(next)
  }

  /** Show a different address in a tab without a step in its history; its view stays (see `PageViewProps.setAddress`). */
  replaceAddress(tabId: string, address: string): void {
    const target = normalizeAddress(address)
    this.update(this.changeTab(this.layout.getSnapshot(), tabId, (tab) => (tab.address === target ? tab : { ...tab, address: target })))
  }

  /** The first tab, anywhere, whose address satisfies `test`. */
  findTab(test: (address: string) => boolean): TabState | undefined {
    return tree.allTabs(this.layout.getSnapshot()).find(({ tab }) => test(tab.address))?.tab
  }

  /** Show a tab: bring it to the front of its stack and open its dock if collapsed. */
  showTab(tabId: string): void {
    const layout = this.layout.getSnapshot()
    const found = tree.locateTab(layout, tabId)
    if (!found) return
    const next = tree.activateTab(layout, tabId)
    this.bringOut(next, found.area)
  }

  /** Pin a following tab to the current tab's address, by writing it into `of`. */
  pin(tabId: string): void {
    const subject = this.current()?.address
    if (subject === undefined) return
    this.setSubject(tabId, subject)
  }

  /** Let a pinned tab follow the current tab again, by removing its `of`. */
  unpin(tabId: string): void {
    this.setSubject(tabId, undefined)
  }

  /**
   * Show an address as a page in a dialog above the window, replacing the one
   * there. It is drawn by the same page shell as a tab, so its view has a
   * header, actions, history and state, and keys pressed in it act on it.
   * Returns its tab id.
   */
  openModal(address: string): string {
    this.closeModal()
    const tab = tree.tab(this.ids(), normalizeAddress(address))
    this.modal.set(tab)
    return tab.id
  }

  closeModal(): void {
    const tab = this.modal.getSnapshot()
    if (!tab) return
    this.forget(tab.id)
    this.modal.set(null)
  }

  /** Change one tab, in the layout or in the dialog. */
  private changeTab(layout: LayoutState, tabId: string, fn: (tab: TabState) => TabState): LayoutState {
    const modal = this.modal.getSnapshot()
    if (modal?.id !== tabId) return tree.updateTab(layout, tabId, fn)
    const next = fn(modal)
    if (next !== modal) this.modal.set(next)
    return layout
  }

  /** A tab by id, in the layout or in the dialog. */
  private tabById(layout: LayoutState, tabId: string): TabState | undefined {
    const modal = this.modal.getSnapshot()
    return modal?.id === tabId ? modal : tree.locateTab(layout, tabId)?.tab
  }

  /** Show an address in a float at a point. Returns the float's id. */
  float(address: string, at: { x: number; y: number; above?: number }): string {
    const id = this.ids()
    this.floats.set([...this.floats.getSnapshot(), { id, address: normalizeAddress(address), ...at, kept: false }])
    return id
  }

  /** Keep a float open after the pointer leaves it. */
  keepFloat(id: string): void {
    this.floats.set(this.floats.getSnapshot().map((float) => (float.id === id && !float.kept ? { ...float, kept: true } : float)))
  }

  closeFloat(id: string): void {
    this.floats.set(this.floats.getSnapshot().filter((float) => float.id !== id))
  }

  /** Move a float into the layout, as a tab docked right. Returns the tab's id. */
  pinFloat(id: string): string | undefined {
    const float = this.floats.getSnapshot().find((candidate) => candidate.id === id)
    if (!float) return undefined
    this.closeFloat(id)
    const layout = this.layout.getSnapshot()
    const fresh = tree.tab(this.ids(), float.address)
    const into = tree.stacksOf(layout.docks.right.root)[0]!
    this.bringOut(tree.insertTab(layout, into.id, fresh), 'right')
    return fresh.id
  }

  /** What was current in the stage, the latest first; kept between sessions. */
  recent(): readonly string[] {
    return this.visited
  }

  /** The view state last saved for a tab's current address. */
  viewState(tabId: string): unknown {
    return this.viewStates.get(tabId)
  }

  /** Save a tab's view state; persisted with the layout. */
  setViewState(tabId: string, state: unknown): void {
    this.viewStates.set(tabId, state)
    this.scheduleSave()
  }

  /** The layout with every view state: what `restore` takes back. */
  serialize(): LayoutState & { states: Record<string, unknown>; recent: string[] } {
    const layout = this.layout.getSnapshot()
    const live = new Set(tree.allTabs(layout).map(({ tab }) => tab.id))
    return { ...layout, states: Object.fromEntries([...this.viewStates].filter(([id]) => live.has(id))), recent: this.visited }
  }

  /** Replace the layout with a serialized one. A malformed one gives the default layout. */
  restore(value: unknown): void {
    const parsed = parseLayout(value)
    if (!parsed) {
      this.layout.set(defaultLayout(this.ids))
      this.viewStates = new Map()
      return
    }
    this.viewStates = new Map(Object.entries(parsed.states))
    const { recent } = value as { recent?: unknown }
    this.visited = Array.isArray(recent) ? recent.filter((address) => typeof address === 'string').slice(0, MAX_RECENT) : []
    this.layout.set(this.fillStage(parsed.layout))
    // the settings were a tab once
    for (const { tab } of tree.allTabs(parsed.layout))
      if (isSettings(tab.address)) this.layout.set(this.fillStage(tree.removeTab(this.layout.getSnapshot(), tab.id, this.ids)))
  }

  /** Write the layout now instead of after the delay. */
  async flush(): Promise<void> {
    if (this.saveTimer === undefined) return
    clearTimeout(this.saveTimer)
    this.saveTimer = undefined
    await this.save()
  }

  /** A stack in the stage to open new tabs in: the focused one if it is in the stage, else the first. */
  private stageStack(layout: LayoutState): tree.StackNode {
    const stacks = tree.stacksOf(layout.stage)
    return stacks.find((stack) => stack.id === layout.focused) ?? stacks[0]!
  }

  private step(tabId: string, direction: -1 | 1): void {
    const layout = this.layout.getSnapshot()
    const found = this.tabById(layout, tabId)
    const moved = found && tree.stepHistory(found, direction, this.viewStates.get(tabId))
    if (!moved) return
    this.forgetReveal(tabId)
    if (moved.state === undefined) this.viewStates.delete(tabId)
    else this.viewStates.set(tabId, moved.state)
    this.update(
      tree.activateTab(
        this.changeTab(layout, tabId, () => moved.tab),
        tabId,
      ),
    )
  }

  private setSubject(tabId: string, subject: string | undefined): void {
    const layout = this.layout.getSnapshot()
    const found = this.tabById(layout, tabId)
    if (!found) return
    const parsed = parseAddress(found.address)
    if (parsed.scheme !== 'topos') return
    const params = { ...parsed.params }
    if (subject === undefined) delete params[SUBJECT_PARAM]
    else params[SUBJECT_PARAM] = subject
    const address = formatAddress({ ...parsed, params })
    this.update(this.changeTab(layout, tabId, (tab) => ({ ...tab, address })))
  }

  /** Ask a tab's view to show something (see `Location`). */
  reveal(tabId: string, location: Location): void {
    this.reveals.set(new Map(this.reveals.getSnapshot()).set(tabId, { ...location, seq: ++this.revealSeq }))
  }

  private forgetReveal(tabId: string): void {
    if (!this.reveals.getSnapshot().has(tabId)) return
    const reveals = new Map(this.reveals.getSnapshot())
    reveals.delete(tabId)
    this.reveals.set(reveals)
  }

  private forget(tabId: string): void {
    this.viewStates.delete(tabId)
    if (this.reveals.getSnapshot().has(tabId)) {
      const reveals = new Map(this.reveals.getSnapshot())
      reveals.delete(tabId)
      this.reveals.set(reveals)
    }
    if (this.reading.getSnapshot().has(tabId)) {
      const reading = new Map(this.reading.getSnapshot())
      reading.delete(tabId)
      this.reading.set(reading)
    }
    if (this.modes.getSnapshot().has(tabId)) {
      const modes = new Map(this.modes.getSnapshot())
      modes.delete(tabId)
      this.modes.set(modes)
    }
  }

  private async load(): Promise<void> {
    if (this.tabless) return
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

  /** The stage is never bare: with no tab left it has a new one. */
  private fillStage(layout: LayoutState): LayoutState {
    const stacks = tree.stacksOf(layout.stage)
    if (stacks.some((stack) => stack.tabs.length > 0)) return layout
    // where the focus is stays as it was
    return { ...tree.insertTab(layout, stacks[0]!.id, tree.tab(this.ids(), NEW_TAB)), focused: layout.focused }
  }

  private update(layout: LayoutState): void {
    if (layout === this.layout.getSnapshot()) return
    this.layout.set(this.fillStage(layout))
    const address = this.current()?.address
    if (address !== undefined && address !== NEW_TAB && address !== this.visited[0])
      this.visited = [address, ...this.visited.filter((other) => other !== address)].slice(0, MAX_RECENT)
    this.scheduleSave()
  }

  private scheduleSave(): void {
    if (this.tabless) return
    clearTimeout(this.saveTimer)
    this.saveTimer = setTimeout(() => {
      this.saveTimer = undefined
      void this.save()
    }, this.config.saveDelay ?? 500)
  }

  /** A new id, unique in the current layout and floats. */
  private ids = (): string => {
    const layout = this.layout?.getSnapshot()
    const taken = new Set<string>()
    if (layout) {
      for (const area of tree.AREAS) {
        const walk = (node: tree.LayoutNode): void => {
          taken.add(node.id)
          if (node.kind === 'split') node.children.forEach(walk)
          else node.tabs.forEach((tab) => taken.add(tab.id))
        }
        walk(tree.rootOf(layout, area))
      }
    }
    for (const float of this.floats?.getSnapshot() ?? []) taken.add(float.id)
    let id: string
    do id = `n${this.nextId++}`
    while (taken.has(id))
    return id
  }

  /** Keep tabs on their files: follow renames, close tabs of deleted files and folders. */
  private followChanges(changes: FsChange[]): void {
    let layout = this.layout.getSnapshot()
    for (const change of changes) {
      if (change.kind === 'rename' && change.oldPath !== undefined) {
        const from = change.oldPath
        const to = change.path
        const rename = (address: string) => renameInAddress(address, from, to, this.ctx.addresses.addressParamsOf)
        for (const { tab } of tree.allTabs(layout)) {
          const moved = {
            ...tab,
            address: rename(tab.address),
            back: tab.back.map((e) => ({ ...e, address: rename(e.address) })),
            forward: tab.forward.map((e) => ({ ...e, address: rename(e.address) })),
          }
          if (
            moved.address !== tab.address ||
            moved.back.some((e, i) => e.address !== tab.back[i]!.address) ||
            moved.forward.some((e, i) => e.address !== tab.forward[i]!.address)
          ) {
            layout = tree.updateTab(layout, tab.id, () => moved)
          }
        }
        this.floats.set(this.floats.getSnapshot().map((float) => ({ ...float, address: rename(float.address) })))
        this.visited = this.visited.map(rename)
        const modal = this.modal.getSnapshot()
        if (modal && rename(modal.address) !== modal.address) this.modal.set({ ...modal, address: rename(modal.address) })
      } else if (change.kind === 'delete') {
        for (const { tab } of tree.allTabs(layout)) {
          if (!addressWithin(tab.address, change.path)) continue
          this.forget(tab.id)
          layout = tree.removeTab(layout, tab.id, this.ids)
        }
        this.floats.set(this.floats.getSnapshot().filter((float) => !addressWithin(float.address, change.path)))
        const modal = this.modal.getSnapshot()
        if (modal && addressWithin(modal.address, change.path)) this.closeModal()
      }
    }
    this.update(layout)
  }
}
