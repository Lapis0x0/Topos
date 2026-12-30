import { useEffect, useRef, useState, type DragEvent, type ReactNode, type RefObject } from 'react'
import type { Context } from '@topos/cordis'
import { Icon, IconButton, liftDragImage, Menu, type MenuEntry } from '@topos/ui'
import { hotkeyLabel } from '../hotkeys.ts'
import { Observable } from '../store.ts'
import { useFramework, useObservable, useT } from '../ui/hooks.ts'
import type { Action, ActionRun } from './actions.ts'

/** The context menu of `ctx.actions.menu`, drawn by the framework from the actions that apply to its targets. */
export function ActionMenuHost() {
  const ctx = useFramework()
  const t = useT(ctx)
  const state = useObservable(ctx.actions.menu)
  useObservable(ctx.actions.list)
  if (!state) return null
  const at = { x: state.x, y: state.y }
  // each menu is one of its own: a second one opened over the first starts afresh
  if (state.entries) {
    return <Menu key={`${at.x},${at.y}`} label={state.label} entries={state.entries} at={at} onClose={() => ctx.actions.closeMenu()} />
  }
  const entries = actionEntries(ctx, state.targets)
  if (entries.length === 0) return null
  if (state.targets.length > 1) entries.unshift({ kind: 'heading', label: t('core.actions.selected', { count: state.targets.length }) })
  return <Menu label={t('core.actions.menu')} entries={entries} at={at} onClose={() => ctx.actions.closeMenu()} />
}

/** The actions that apply to `targets` as menu entries, their groups set apart. */
export function actionEntries(ctx: Context, targets: readonly string[], keep: (action: Action) => boolean = () => true): MenuEntry[] {
  const run: ActionRun = { targets }
  const entries: MenuEntry[] = []
  let group: string | undefined
  for (const action of ctx.actions.forTargets(targets).filter(keep)) {
    if (group !== undefined && action.group !== group) entries.push({ kind: 'separator' })
    group = action.group
    const hotkey = ctx.actions.hotkeyOf(action)
    entries.push({
      id: action.id,
      label: action.title(run),
      icon: action.icon,
      hint: hotkey ? hotkeyLabel(hotkey) : undefined,
      danger: action.group === 'danger',
      run: () => void ctx.actions.run(action.id, run),
    })
  }
  return entries
}

/** The header buttons for a page: its address's header actions, then the menu of all its actions. */
export function HeaderActions({ ctx, address, before }: { ctx: Context; address: string; before?: ReactNode }) {
  const t = useT(ctx)
  useObservable(ctx.actions.list)
  const run = { targets: [address] }
  return (
    <span className="topos-pane-actions">
      {before}
      {ctx.actions.forHeader(address).map((action) => {
        const hotkey = ctx.actions.hotkeyOf(action)
        return (
          <IconButton
            key={action.id}
            icon={action.icon!}
            size="sm"
            label={action.title(run)}
            hint={hotkey ? hotkeyLabel(hotkey) : undefined}
            data-action={action.id}
            onClick={() => ctx.actions.run(action.id, run)}
          />
        )
      })}
      {ctx.actions.forTargets([address]).length > 0 && (
        <IconButton
          icon="more"
          size="sm"
          label={t('core.actions.more')}
          onClick={(event) => {
            const box = event.currentTarget.getBoundingClientRect()
            ctx.actions.showMenu([address], { x: box.left, y: box.bottom + 4 })
          }}
        />
      )}
    </span>
  )
}

/** The data type of dragged addresses: a JSON list. */
export const ADDRESSES_MIME = 'application/x-topos-addresses'

const dragged = new Observable<readonly string[] | null>(null)

/** Props that make an element drag `addresses`, for drops onto other addresses (see `useAddressDrop`). */
export function addressDragProps(addresses: readonly string[]) {
  return {
    draggable: true,
    onDragStart: (event: DragEvent<HTMLElement>) => {
      liftDragImage(event, event.currentTarget)
      event.dataTransfer.setData(ADDRESSES_MIME, JSON.stringify(addresses))
      event.dataTransfer.setData('text/plain', addresses.join('\n'))
      event.dataTransfer.effectAllowed = 'move'
      dragged.set(addresses)
    },
    onDragEnd: () => dragged.set(null),
  }
}

/**
 * Make an element a place to drop addresses onto `destination`. While
 * something is dragged over it, `offer` is the action a drop would run,
 * named for the drop point; the element shows it with `DropLabel`.
 */
export function useAddressDrop(ctx: Context, destination: string) {
  const [over, setOver] = useState(false)
  // read, not subscribed: what is dragged does not change during a drag, and only the element under the pointer needs it
  const items = over ? dragged.getSnapshot() : null
  const best = (list: readonly string[] | null) => (list ? ctx.actions.forDrop(list, destination)[0] : undefined)
  const offer = over ? best(items) : undefined
  const accept = (event: DragEvent<HTMLElement>) => {
    if (!event.dataTransfer.types.includes(ADDRESSES_MIME) || !best(dragged.getSnapshot())) return
    event.preventDefault()
    event.stopPropagation()
    setOver(true)
  }
  const props = {
    // Entering counts as being over: a browser may not send dragover until the pointer moves again.
    onDragEnter: accept,
    onDragOver: accept,
    onDragLeave: (event: DragEvent<HTMLElement>) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false)
    },
    onDrop: (event: DragEvent<HTMLElement>) => {
      setOver(false)
      const list = dragged.getSnapshot()
      const action = best(list)
      if (!list || !action) return
      event.preventDefault()
      event.stopPropagation()
      ctx.actions.run(action.id, { targets: list, destination })
      dragged.set(null)
    },
  }
  return { props, offer: offer && items ? { action: offer, run: { targets: items, destination } } : undefined }
}

/** What a drop would do, shown at the drop point. */
export function DropLabel({ action, run }: { action: Action; run: ActionRun }) {
  return (
    <span className="topos-drop-label" role="status">
      {action.icon && <Icon icon={action.icon} size={13} />}
      {action.drop!.title(run)}
    </span>
  )
}

/**
 * Publish what the actions of an element act on while the focus is inside
 * it: a view's selection (level 1), or a page's address (level 2). `targets`
 * is read when a key is pressed or a menu opens, so it may change freely.
 */
export function usePublishedTargets(element: RefObject<Element | null>, targets: () => readonly string[], level: 1 | 2 = 1) {
  const ctx = useFramework()
  const latest = useRef(targets)
  useEffect(() => {
    latest.current = targets
  })
  useEffect(() => {
    if (!element.current) return
    return ctx.actions.publishTargets(element.current, () => latest.current(), level)
  }, [ctx, element, level])
}
