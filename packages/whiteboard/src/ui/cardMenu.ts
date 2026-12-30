// The bottom-centre creation bar — Obsidian Canvas's `.canvas-card-menu`.
//
// Every button is both a click and a handle to drag a card off, which is
// Canvas's arrangement (`dragTempNode`) and for its reason: the bar is where
// the eye already is when a card is wanted, so "put one *there*" should not
// have to be asked for somewhere else. A press is raised as one `onPress`
// rather than as a click and a drag, because at pointerdown the two are still
// the same gesture — the canvas decides which it was from how far the pointer
// travelled, the same way a press on a card decides between editing it and
// moving it.
//
// `click` is left for what comes without a press: the keyboard, where there is
// no pointer to follow and a button must still activate, and in WebKit the
// first click after something was dragged and dropped, whose `pointerdown` it
// leaves out.
//
// Our bar carries a fourth button Canvas's does not: the web card. Canvas
// offers "add website" only from its creation menu, but for us this is the one
// card type with no other way to be created at all — web cards shipped with
// an import path and no new-card path.
//
// This class is a renderer, like ui/selectionToolbar.ts: it knows how to draw
// a row of buttons and raise their presses, and nothing about boards.
//
// Popout safety: every element is created from the `Document` handed in.

import { type BoardIconName, createIcon } from './icons.ts'
import { CARD_MENU_CREATE_LINGER_MS, CARD_MENU_HOVER_LINGER_MS } from './constants.ts'

const MENU_CLASS = 'topos-whiteboard-card-menu'
const MENU_HIDDEN_CLASS = 'topos-whiteboard-card-menu-hidden'
const MENU_COLLAPSED_CLASS = 'topos-whiteboard-card-menu-collapsed'
const HANDLE_CLASS = 'topos-whiteboard-card-menu-handle'
const HANDLE_NEAR_CLASS = 'topos-whiteboard-card-menu-handle-near'
/** How far the bar and its handle stand off whatever covers the bottom of
 * the board — see `syncPlacement`. */
/** The handle's grip line as creation-bar.css draws it: 36px by 4px, on
 * 6px of padding at the bottom of the handle. The fold lands on exactly this
 * line. */
const HANDLE_GRIP_HALF_WIDTH_PX = 18
const GRIP_HEIGHT_PX = 4
const GRIP_INSET_PX = 6
/** The bar's bottom edge above the board's — creation-bar.css's `bottom`. */
const MENU_INSET_PX = 16
/** How near a pointer comes to the grip before the grip answers it. */
const GRIP_PROXIMITY_PX = 80
const BUTTON_CLASS = 'topos-whiteboard-card-menu-button'

export type CardMenuIconName = BoardIconName

export type CardMenuAction = Readonly<{
  label: string
  icon: CardMenuIconName
  /** Activated from the keyboard, which names no place: create wherever this
   * action's default is. */
  onSelect: () => void
  /** Pressed with a pointer, which does: raised at pointerdown, before a
   * click and a drag have become different things. */
  onPress: (event: PointerEvent) => void
}>

export class CardMenu {
  private readonly el: HTMLElement
  /** What is left of the bar while it is tucked away: a short grip line where
   * its bottom edge was, and the place a pointer brings it back from. */
  private readonly handleEl: HTMLElement
  /** Whether the bar tucks itself away when no pointer is over it — decided
   * by the owner (`setAutoCollapse`), not by this renderer. */
  private autoCollapse = false
  /** A mouse or pen over the bar or its handle. A touch never hovers: a tap
   * on the handle opens the bar and holds it as a hover leaving would. */
  private hovered = false
  /**
   * The earliest the bar may tuck itself away (`performance.now()` time). Every
   * time the bar is reached for, this moves later — never earlier: reaching
   * for it says it is about to be wanted again, and a card made from it says
   * so more strongly than a hover (`hold`). Until then, working on the board
   * does not tuck it away either.
   */
  private holdUntil = 0
  private collapseTimer: number | null = null
  private readonly resizeObserver: ResizeObserver | null

  constructor(
    private readonly doc: Document,
    parent: HTMLElement,
    actions: readonly CardMenuAction[],
  ) {
    const el = doc.createElement('div')
    el.className = MENU_CLASS
    // Each button's distance from the nearer end, which orders the icons'
    // part of the fold (creation-bar.css).
    actions.forEach((action, index) => {
      const rank = Math.min(index, actions.length - 1 - index)
      this.appendButton(el, action).style.setProperty('--topos-card-menu-rank', String(rank))
    })
    el.style.setProperty('--topos-card-menu-ranks', String(Math.floor((actions.length - 1) / 2)))
    const handle = doc.createElement('div')
    handle.className = HANDLE_CLASS
    handle.setAttribute('aria-hidden', 'true')
    parent.append(el, handle)
    this.el = el
    this.handleEl = handle
    for (const target of [el, handle]) {
      target.addEventListener('pointerenter', this.onPointerEnter)
      target.addEventListener('pointerleave', this.onPointerLeave)
    }
    const win = doc.defaultView
    this.resizeObserver = win ? new win.ResizeObserver(this.syncPlacement) : null
    this.resizeObserver?.observe(parent)
    this.syncPlacement()
  }

  contains(node: Node): boolean {
    return this.el.contains(node) || this.handleEl.contains(node)
  }

  /**
   * Whether the bar gets out of the way when it is not being reached for.
   * Turned on once the board is being worked on, and off while there is
   * nothing on it — an empty board's hint points at this bar. Turning it on
   * (every press on the board does) tucks the bar away at once, unless it
   * was reached for recently enough to still be held out (`holdUntil`).
   */
  setAutoCollapse(enabled: boolean): void {
    this.autoCollapse = enabled
    if (!enabled) this.setCollapsed(false)
    else if (!this.hovered && this.now() >= this.holdUntil) {
      this.setCollapsed(true)
    }
  }

  /**
   * Takes the bar off screen while the board cannot accept a new card: zoomed
   * out past the point where a card's content is built at all (a card created
   * there would be an empty rectangle with no editor, which is why
   * `createTextCardAt` already declines).
   */
  setAvailable(available: boolean): void {
    this.el.classList.toggle(MENU_HIDDEN_CLASS, !available)
    this.handleEl.classList.toggle(MENU_HIDDEN_CLASS, !available)
    if (available) this.syncPlacement()
  }

  destroy(): void {
    this.clearCollapseTimer()
    this.setCollapsed(false)
    this.resizeObserver?.disconnect()
    this.el.remove()
    this.handleEl.remove()
  }

  private readonly onPointerEnter = (event: PointerEvent): void => {
    this.setCollapsed(false)
    if (event.pointerType === 'touch') this.hold(CARD_MENU_HOVER_LINGER_MS)
    else this.hovered = true
  }

  private readonly onPointerLeave = (event: PointerEvent): void => {
    if (event.pointerType === 'touch') return
    this.hovered = false
    this.hold(CARD_MENU_HOVER_LINGER_MS)
  }

  /** Keeps the bar out for at least `ms` from now, then lets it tuck itself
   * away if nothing else is holding it by then. */
  private hold(ms: number): void {
    const win = this.doc.defaultView
    if (!win) return
    this.holdUntil = Math.max(this.holdUntil, this.now() + ms)
    this.clearCollapseTimer()
    this.collapseTimer = win.setTimeout(() => {
      this.collapseTimer = null
      if (this.autoCollapse && !this.hovered) this.setCollapsed(true)
    }, this.holdUntil - this.now())
  }

  private now(): number {
    return this.doc.defaultView?.performance.now() ?? 0
  }

  private setCollapsed(collapsed: boolean): void {
    if (this.el.classList.contains(MENU_COLLAPSED_CLASS) === collapsed) return
    this.el.classList.toggle(MENU_COLLAPSED_CLASS, collapsed)
    this.handleEl.classList.toggle(MENU_COLLAPSED_CLASS, collapsed)
    // The grip answers an approaching pointer only while it is all there is
    // of the bar; the listener is not left running over an open one.
    if (collapsed) {
      this.doc.addEventListener('pointermove', this.onProximityMove, {
        passive: true,
      })
    } else {
      this.doc.removeEventListener('pointermove', this.onProximityMove)
      this.handleEl.classList.remove(HANDLE_NEAR_CLASS)
    }
  }

  /** Marks the grip as approached while a mouse or pen is within
   * `GRIP_PROXIMITY_PX` of its line — a hint that there is something to
   * reach for, not an opening. */
  private readonly onProximityMove = (event: PointerEvent): void => {
    if (event.pointerType === 'touch') return
    const box = this.handleEl.getBoundingClientRect()
    const gripY = box.bottom - GRIP_INSET_PX - GRIP_HEIGHT_PX / 2
    const dx = Math.max(0, Math.abs(event.clientX - (box.left + box.width / 2)) - HANDLE_GRIP_HALF_WIDTH_PX)
    const near = Math.hypot(dx, event.clientY - gripY) <= GRIP_PROXIMITY_PX
    this.handleEl.classList.toggle(HANDLE_NEAR_CLASS, near)
  }

  private clearCollapseTimer(): void {
    if (this.collapseTimer === null) return
    this.doc.defaultView?.clearTimeout(this.collapseTimer)
    this.collapseTimer = null
  }

  /** Measures what folds the bar onto the grip: its bottom edge dropped onto
   * the grip's, and its box scaled to the grip's line. */
  private readonly syncPlacement = (): void => {
    const width = this.el.offsetWidth
    const height = this.el.offsetHeight
    // Unmeasurable while the bar is not displayed; `setAvailable` asks again.
    if (width === 0 || height === 0) return
    this.el.style.setProperty('--topos-card-menu-drop', `${MENU_INSET_PX - GRIP_INSET_PX}px`)
    this.el.style.setProperty('--topos-card-menu-fold-x', String((HANDLE_GRIP_HALF_WIDTH_PX * 2) / width))
    this.el.style.setProperty('--topos-card-menu-fold-y', String(GRIP_HEIGHT_PX / height))
  }

  private appendButton(parent: HTMLElement, action: CardMenuAction): HTMLButtonElement {
    const button = this.doc.createElement('button')
    // `clickable-icon` is Obsidian's own icon-button treatment, the same class
    // Canvas's card menu buttons carry.
    button.className = `topos-whiteboard-icon-button ${BUTTON_CLASS}`
    button.type = 'button'
    button.setAttribute('aria-label', action.label)
    button.appendChild(createIcon(this.doc, action.icon))
    let pressed = false
    button.addEventListener('click', (event) => {
      // A pointer press was already handled at pointerdown.
      if (pressed) return
      event.preventDefault()
      this.hold(CARD_MENU_CREATE_LINGER_MS)
      action.onSelect()
    })
    button.addEventListener('pointerdown', (event) => {
      if (!event.isPrimary || event.button !== 0) return
      // Nothing this press does is the default one: no text selection, and no
      // focus ring landing on a button whose card is about to be dragged
      // somewhere else. Canvas's `dragTempNode` opens the same way.
      event.preventDefault()
      this.hold(CARD_MENU_CREATE_LINGER_MS)
      pressed = true
      // Its click, if one comes, comes right after it is let go.
      const win = this.doc.defaultView
      const released = () => {
        win?.removeEventListener('pointerup', released, true)
        win?.removeEventListener('pointercancel', released, true)
        win?.setTimeout(() => (pressed = false))
      }
      win?.addEventListener('pointerup', released, true)
      win?.addEventListener('pointercancel', released, true)
      action.onPress(event)
    })
    parent.appendChild(button)
    return button
  }
}
