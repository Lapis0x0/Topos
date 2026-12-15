import { Service, type Context } from '@topos/cordis'
import type { IconSource } from '@topos/ui'
import { bestScore, inspectRegistrations, isToposError, parseAddress, type AddressPattern, type ParsedAddress } from '../../shared/index.ts'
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
  /** A key combination such as `Mod+P`. The person can rebind it in the settings. */
  hotkey?: string
  /**
   * The addresses it acts on. Without patterns it is a global action: it
   * takes no targets and shows in the palette only.
   */
  patterns?: readonly AddressPattern[]
  /** Whether it can act on several targets at once (a multiple selection). Default false. */
  multiple?: boolean
  /** Show it as a button in the header of pages whose address it applies to. Needs `icon`. */
  header?: boolean
  /**
   * Offer it when its targets are dragged onto an address matching `onto`;
   * the run gets that address as `destination`. `title` names it at the drop point.
   */
  drop?: { onto: readonly AddressPattern[]; title: (run: ActionRun) => string }
  /** Whether it can run on these targets right now. */
  available?: (run: ActionRun) => boolean
  run(run: ActionRun): void | Promise<void>
}

/** A context menu of actions, open at a point. */
export interface ActionMenuState {
  targets: readonly string[]
  x: number
  y: number
}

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

  /** The actions for a context menu on `targets`, in menu order. Drop-only offers are left out. */
  forTargets(targets: readonly string[]): Action[] {
    if (targets.length === 0) return []
    return this.sorted().filter((action) => action.patterns && this.applies(action, { targets }))
  }

  /** The actions of the palette: the global ones, and those that apply to the current address. */
  forPalette(current: string | undefined): { action: Action; run: ActionRun }[] {
    return this.sorted().flatMap((action) => {
      const run = { targets: action.patterns ? (current === undefined ? [] : [current]) : [] }
      return this.applies(action, run) ? [{ action, run }] : []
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
   * Handle a key press for the window: run the first action whose hotkey it
   * is, on `current` when the action takes targets. Returns whether one ran.
   */
  handleKey(event: KeyboardEvent, current: string | undefined): boolean {
    for (const action of this.list.getSnapshot()) {
      const hotkey = this.hotkeyOf(action)
      if (!hotkey || !matchesHotkey(event, hotkey)) continue
      const run = { targets: action.patterns ? (current === undefined ? [] : [current]) : [] }
      if (!this.applies(action, run)) continue
      event.preventDefault()
      event.stopPropagation()
      this.run(action.id, run)
      return true
    }
    return false
  }

  /** Pairs of actions bound to the same hotkey; the second one never gets it. */
  conflicts(): { hotkey: string; kept: string; lost: string }[] {
    const owners = new Map<string, string>()
    const found: { hotkey: string; kept: string; lost: string }[] = []
    for (const action of this.list.getSnapshot()) {
      const hotkey = this.hotkeyOf(action)
      if (!hotkey) continue
      const key = normalizeHotkey(hotkey)
      const owner = owners.get(key)
      if (owner) found.push({ hotkey, kept: owner, lost: action.id })
      else owners.set(key, action.id)
    }
    return found
  }

  /** Open the context menu of `targets` at a point. */
  showMenu(targets: readonly string[], at: { x: number; y: number }): void {
    this.menu.set({ targets, x: at.x, y: at.y })
  }

  closeMenu(): void {
    this.menu.set(null)
  }

  private sorted(): Action[] {
    return [...this.list.getSnapshot()].sort((a, b) => ACTION_GROUPS.indexOf(a.group) - ACTION_GROUPS.indexOf(b.group))
  }
}
