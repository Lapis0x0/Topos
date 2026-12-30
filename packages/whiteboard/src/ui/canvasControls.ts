// The top-right control column — Obsidian Canvas's `.canvas-controls`, the
// visible way back for someone who has panned or zoomed themselves lost and
// knows none of the keys.
//
// Canvas's column has four groups: settings, zoom, history, help. This one has
// the two that have something behind them here — zoom and history. A settings
// button with no settings, or a help button with no help, would be copying the
// look without the reason; they go where Canvas puts them when there is
// something to put there.
//
// A renderer like ui/cardMenu.ts: it draws buttons and raises their clicks,
// and knows nothing about boards. Every element is created from the
// `Document` handed in (popout safety).

import { type BoardIconName, createIcon } from './icons.ts'

const CONTROLS_CLASS = 'topos-whiteboard-controls'
const GROUP_CLASS = 'topos-whiteboard-control-group'
const ITEM_CLASS = 'topos-whiteboard-control-item'
const ITEM_DISABLED_CLASS = 'topos-is-disabled'
const ITEM_READOUT_CLASS = 'topos-whiteboard-control-readout'

export type CanvasControlIconName = BoardIconName

export type CanvasControl = Readonly<
  {
    /** The tooltip. A function for a switch, whose tooltip names what a
     * click does next — asked again on every `refresh`. */
    label: string | (() => string)
    onSelect: () => void
    /** Asked again on every `refresh`; a control without it is always on. */
    isEnabled?: () => boolean
  } & (
    | {
        /** A function for a switch, which shows its state by its icon alone
         * (`map` / `map-off`) — asked again on every `refresh`. */
        icon: CanvasControlIconName | (() => CanvasControlIconName)
        readout?: never
      }
    | {
        icon?: never
        /** A control that shows a value instead of an icon — the zoom
         * percentage. Asked again on every `refreshReadouts`. */
        readout: () => string
      }
  )
>

export class CanvasControls {
  private readonly el: HTMLElement
  private readonly stateful: {
    button: HTMLButtonElement
    isEnabled?: () => boolean
    label?: () => string
    icon?: () => CanvasControlIconName
    /** The icon the button is drawn with now, so `refresh` redraws it only
     * when it changes. */
    shownIcon?: CanvasControlIconName
  }[] = []
  private readonly readouts: {
    el: HTMLElement
    read: () => string
  }[] = []

  constructor(
    private readonly doc: Document,
    parent: HTMLElement,
    groups: readonly (readonly CanvasControl[])[],
  ) {
    const el = doc.createElement('div')
    el.className = CONTROLS_CLASS
    for (const controls of groups) {
      const group = doc.createElement('div')
      group.className = GROUP_CLASS
      for (const control of controls) this.appendItem(group, control)
      el.appendChild(group)
    }
    parent.appendChild(el)
    this.el = el
    this.refresh()
  }

  contains(node: Node): boolean {
    return this.el === node || this.el.contains(node)
  }

  /** Re-asks every control whether it can act now (undo with nothing to
   * undo is shown, and greyed, like Canvas's), and every switch which way
   * it is set. */
  refresh(): void {
    for (const item of this.stateful) {
      const { button, isEnabled, label, icon } = item
      if (isEnabled) {
        const enabled = isEnabled()
        button.classList.toggle(ITEM_DISABLED_CLASS, !enabled)
        button.setAttribute('aria-disabled', String(!enabled))
      }
      if (label) button.setAttribute('aria-label', label())
      if (icon) {
        const name = icon()
        if (name !== item.shownIcon) {
          item.shownIcon = name
          button.replaceChildren(createIcon(this.doc, name))
        }
      }
    }
  }

  /** Re-reads every value-showing control. Called on every camera frame, so
   * the text is only written when it actually changed. */
  refreshReadouts(): void {
    for (const { el, read } of this.readouts) {
      const text = read()
      if (el.textContent !== text) el.textContent = text
    }
  }

  destroy(): void {
    this.el.remove()
  }

  private appendItem(parent: HTMLElement, control: CanvasControl): void {
    const button = this.doc.createElement('button')
    button.className = ITEM_CLASS
    button.type = 'button'
    // A switch's label and icon are drawn by `refresh`, which the
    // constructor runs once every item is in.
    let label: (() => string) | null = null
    if (typeof control.label === 'function') label = control.label
    else button.setAttribute('aria-label', control.label)
    let icon: (() => CanvasControlIconName) | null = null
    if (control.readout) {
      button.classList.add(ITEM_READOUT_CLASS)
      const text = this.doc.createElement('span')
      text.textContent = control.readout()
      button.appendChild(text)
      this.readouts.push({ el: text, read: control.readout })
    } else if (typeof control.icon === 'function') {
      icon = control.icon
    } else {
      button.appendChild(createIcon(this.doc, control.icon))
    }
    // A click here is about the board, not the button: keeping focus where it
    // was keeps the board's keys (Space, Mod+Z) working after it.
    button.addEventListener('mousedown', (event) => {
      event.preventDefault()
    })
    button.addEventListener('click', (event) => {
      event.preventDefault()
      if (control.isEnabled && !control.isEnabled()) return
      control.onSelect()
    })
    if (control.isEnabled || label || icon) {
      this.stateful.push({
        button,
        isEnabled: control.isEnabled,
        label: label ?? undefined,
        icon: icon ?? undefined,
      })
    }
    parent.appendChild(button)
  }
}
