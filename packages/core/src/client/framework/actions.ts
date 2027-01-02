import { Service, type Context } from '@topos/cordis'
import type { Anchor, IconSource, MenuEntry } from '@topos/ui'
import {
  bestScore,
  inspectRegistrations,
  isToposError,
  parseAddress,
  patternListsOverlap,
  type AddressPattern,
  type ParsedAddress,
} from '../../shared/index.ts'
import { matchesHotkey, normalizeHotkey } from '../hotkeys.ts'
import { Observable } from '../store.ts'

declare module '@topos/cordis' {
  interface Context {
    actions: Actions
  }
}

/** Menu sections, in the order they appear: open, edit, organize, share, then the dangerous ones. */
export type ActionGroup = 'open' | 'edit' | 'organize' | 'share' | 'danger'
export const ACTION_GROUPS: readonly ActionGroup[] = ['open', 'edit', 'organize', 'share', 'danger']

/** What an action is run on. */
export interface ActionRun {
  /** The addresses acted on, normalized; empty for an action without `patterns`. */
  targets: readonly string[]
  /** For a drop: the address the targets were dropped onto. */
  destination?: string
}

export interface Action {
  /** Stable identity, e.g. `file.rename`. */
  id: string
  /** The name shown in menus and the palette, resolved when shown; it may depend on the targets (`删除 3 项`). */
  title: (run: ActionRun) => string
  icon?: IconSource
  group: ActionGroup
  /**
   * A key combination such as `Mod+P`. The person can rebind it in the
   * settings. The window sees a key after the focused view did, and only if
   * the view left it alone (did not call `preventDefault`), so an editor keeps
   * its own keys. A key without Mod, Ctrl or Alt never fires inside an
   * editable element (F1–F12 excepted), and acts only on what has the focus.
   */
  hotkey?: string
  /** Take the key before the focused view sees it. Only for a few application keys, such as the palette. */
  preempt?: boolean
  /**
   * The addresses it acts on. Without patterns it is a global action: it
   * takes no targets and shows in the palette only.
   */
  patterns?: readonly AddressPattern[]
  /** Whether it can act on several targets at once (a multiple selection). Default false. */
  multiple?: boolean
  /** Show it as a button in the header of pages whose address it applies to. Needs `icon`. */
  header?: boolean
  /** Keep it at hand on the ribbon, the strip along the window's left edge. For a global action with an `icon`. A number is its place there until the person drags it, lower first; `true` is 0. */
  ribbon?: boolean | number
  /** The address it leads to. Dots other plugins put on that address show on its ribbon button. */
  opens?: string
  /**
   * Offer it when its targets are dragged onto an address matching `onto`;
   * the run gets that address as `destination`. `title` names it at the drop point.
   */
  drop?: { onto: readonly AddressPattern[]; title: (run: ActionRun) => string }
  /** Whether it can run on these targets right now. */
  available?: (run: ActionRun) => boolean
  run(run: ActionRun): void | Promise<void>
}

/**
 * A context menu, open at a point: of the actions of some addresses, or of
 * entries a view wrote itself, for the things inside it that have no address
 * (the cards of a whiteboard).
 */
export type ActionMenuState = { at: Anchor; /** Another for each menu opened. */ id: number } & (
  { targets: readonly string[]; entries?: undefined } | { label: string; entries: readonly MenuEntry[]; targets?: undefined }
)

const parse = (address: string): ParsedAddress | undefined => {
  try {
    return parseAddress(address)
  } catch (error) {
    if (isToposError(error, 'INVALID_ADDRESS')) return undefined
    throw error
  }
}

const matches = (patterns: readonly AddressPattern[], address: string) => {
  const target = parse(address)
  return target !== undefined && bestScore(patterns, target) > 0
}

/**
 * What actions act on, from the focus outwards: the selection a view
 * published (level 1), the page the focus is in (level 2), then the current
 * stage tab (level 3). Each level is a list of addresses.
 */
export type TargetChain = readonly { level: 1 | 2 | 3; targets: readonly string[] }[]

/** A hotkey with no Mod, Ctrl or Alt: a plain key, at most with Shift. */
export function isBareHotkey(hotkey: string): boolean {
  return !hotkey
    .split('+')
    .slice(0, -1)
    .some((part) => ['mod', 'ctrl', 'alt', 'meta'].includes(part.toLowerCase()))
}

const EDITABLE = 'input, textarea, select, [contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]'

/** Whether a plain key belongs to the editable element it was pressed in (an input, a text area, editable content): every key but F1–F12. */
function typesText(event: KeyboardEvent): boolean {
  const target = event.target as Element | null
  return !/^F\d{1,2}$/.test(event.key) && !!target?.closest?.(EDITABLE)
}

/**
 * The action registry (`ctx.actions`): everything the person can do, said
 * once. The framework shows each action wherever it applies: in the command
 * palette, in context menus, as a button in a page's header, and at the drop
 * point when its targets are dragged somewhere it accepts. Hotkeys belong to
 * the action that registered them first; a later one with the same key does
 * not take it, and `conflicts` lists such pairs.
 */
export class Actions extends Service {
  readonly list = new Observable<readonly Action[]>([])
  /** The person's own hotkeys by action id; `null` removes an action's hotkey. */
  readonly overrides = new Observable<Readonly<Record<string, string | null>>>({})
  readonly menu = new Observable<ActionMenuState | null>(null)
  private opened = 0
  private published = new WeakMap<Element, { level: 1 | 2; targets: () => readonly string[] }>()

  constructor(ctx: Context) {
    super(ctx, 'actions')
  }

  [inspectRegistrations]() {
    return this.list.getSnapshot().map((action) => action.id)
  }

  /** Add an action. Returns a disposer; unloading the caller also removes it. */
  register(action: Action): () => void {
    if (this.list.getSnapshot().some((other) => other.id === action.id)) throw new Error(`an action "${action.id}" is already registered`)
    return this.ctx.effect(() => {
      this.list.set([...this.list.getSnapshot(), action])
      return () => this.list.set(this.list.getSnapshot().filter((other) => other !== action))
    }, `actions.register(${action.id})`) as () => void
  }

  get(id: string): Action | undefined {
    return this.list.getSnapshot().find((action) => action.id === id)
  }

  /** The hotkey an action answers to: the person's own, else its default. */
  hotkeyOf(action: Action): string | undefined {
    const own = this.overrides.getSnapshot()[action.id]
    return own === null ? undefined : (own ?? action.hotkey)
  }

  /** Whether `action` can run on `run.targets` now. */
  applies(action: Action, run: ActionRun): boolean {
    const { targets } = run
    if (!action.patterns) {
      if (targets.length > 0) return false
    } else {
      if (targets.length === 0 || (targets.length > 1 && !action.multiple)) return false
      if (!targets.every((address) => matches(action.patterns!, address))) return false
    }
    return action.available?.(run) ?? true
  }

  /**
   * Say what an element's actions act on while the focus is inside it: a view
   * publishes its selection (level 1), the page shell its address (level 2).
   * Returns a function that withdraws it.
   */
  publishTargets(element: Element, targets: () => readonly string[], level: 1 | 2 = 1): () => void {
    this.published.set(element, { level, targets })
    return () => {
      if (this.published.get(element)?.targets === targets) this.published.delete(element)
    }
  }

  /** The target chain from `start` (the focused element) outwards, ending with `current`, the current stage tab. */
  chainAt(start: Element | null, current: string | undefined): TargetChain {
    const chain: { level: 1 | 2 | 3; targets: readonly string[] }[] = []
    for (let element = start; element; element = element.parentElement) {
      const found = this.published.get(element)
      if (!found) continue
      const targets = found.targets()
      if (targets.length > 0 && !chain.some((link) => link.level === found.level)) chain.push({ level: found.level, targets })
    }
    if (current !== undefined) chain.push({ level: 3, targets: [current] })
    return chain
  }

  /** How `action` would run from this chain: on the first level it applies to, or with no targets if it takes none. */
  resolve(action: Action, chain: TargetChain, levels: readonly (1 | 2 | 3)[] = [1, 2, 3]): ActionRun | undefined {
    if (!action.patterns) return this.applies(action, { targets: [] }) ? { targets: [] } : undefined
    for (const link of chain) {
      if (!levels.includes(link.level)) continue
      const run = { targets: link.targets }
      if (this.applies(action, run)) return run
    }
    return undefined
  }

  /** The actions for a context menu on `targets`, in menu order. Drop-only offers are left out. */
  forTargets(targets: readonly string[]): Action[] {
    if (targets.length === 0) return []
    return this.sorted().filter((action) => action.patterns && this.applies(action, { targets }))
  }

  /** The actions of the palette: the global ones, and those that apply to something in the target chain. */
  forPalette(chain: TargetChain): { action: Action; run: ActionRun }[] {
    return this.sorted().flatMap((action) => {
      const run = this.resolve(action, chain)
      return run ? [{ action, run }] : []
    })
  }

  /** The header buttons for a page showing `address`. */
  forHeader(address: string): Action[] {
    return this.sorted().filter((action) => action.header && action.icon && action.patterns && this.applies(action, { targets: [address] }))
  }

  /** What dropping `targets` onto `destination` would do, best first. */
  forDrop(targets: readonly string[], destination: string): Action[] {
    return this.list.getSnapshot().filter((action) => {
      if (!action.drop || !matches(action.drop.onto, destination)) return false
      return this.applies(action, { targets, destination })
    })
  }

  /** Run an action. Returns false when there is no such action or it does not apply. */
  run(id: string, run: ActionRun = { targets: [] }): boolean {
    const action = this.get(id)
    if (!action || !this.applies(action, run)) return false
    void Promise.resolve()
      .then(() => action.run(run))
      .catch((error: unknown) => this.ctx.logger('actions').error(error))
    return true
  }

  /**
   * Handle a key press for the window, in one of two passes: `preempt`
   * before the focused view sees the key (only actions marked `preempt`),
   * `after` once it bubbled up untouched. Runs the first action, in
   * registration order, whose hotkey it is and that applies to the target
   * chain from the focused element. Returns whether one ran.
   */
  handleKey(event: KeyboardEvent, current: string | undefined, pass: 'preempt' | 'after' = 'after'): boolean {
    if (pass === 'after' && event.defaultPrevented) return false
    const chain = this.chainAt(event.target as Element | null, current)
    for (const action of this.list.getSnapshot()) {
      if ((action.preempt ?? false) !== (pass === 'preempt')) continue
      const hotkey = this.hotkeyOf(action)
      if (!hotkey || !matchesHotkey(event, hotkey)) continue
      const bare = isBareHotkey(hotkey)
      if (bare && typesText(event)) continue
      // a plain key acts only on what has the focus, never on the current stage tab
      const run = this.resolve(action, chain, bare ? [1, 2] : [1, 2, 3])
      if (!run) continue
      event.preventDefault()
      event.stopPropagation()
      this.run(action.id, run)
      return true
    }
    return false
  }

  /**
   * Pairs of actions bound to the same hotkey that could both apply to one
   * target (both global, or with overlapping patterns). The one registered
   * first keeps the key wherever both apply; `handleKey` follows the same rule.
   */
  conflicts(): { hotkey: string; kept: string; lost: string }[] {
    const bound = this.list.getSnapshot().flatMap((action) => {
      const hotkey = this.hotkeyOf(action)
      return hotkey ? [{ action, hotkey, key: normalizeHotkey(hotkey) }] : []
    })
    const found: { hotkey: string; kept: string; lost: string }[] = []
    bound.forEach((later, i) => {
      const earlier = bound
        .slice(0, i)
        .find((other) => other.key === later.key && patternListsOverlap(other.action.patterns, later.action.patterns))
      if (earlier) found.push({ hotkey: later.hotkey, kept: earlier.action.id, lost: later.action.id })
    })
    return found
  }

  /** Open the context menu of `targets` at a button, or at the pointer of the event that asked for it. */
  showMenu(targets: readonly string[], at: Anchor): void {
    this.menu.set({ targets, at, id: ++this.opened })
  }

  /**
   * Open a menu of a view's own entries. For what is inside a view
   * and has no address; anything with an address gets its actions from
   * `showMenu`.
   */
  showEntries(label: string, entries: readonly MenuEntry[], at: Anchor): void {
    this.menu.set({ label, entries, at, id: ++this.opened })
  }

  closeMenu(): void {
    this.menu.set(null)
  }

  private sorted(): Action[] {
    return [...this.list.getSnapshot()].sort((a, b) => ACTION_GROUPS.indexOf(a.group) - ACTION_GROUPS.indexOf(b.group))
  }
}
