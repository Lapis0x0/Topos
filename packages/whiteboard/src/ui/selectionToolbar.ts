// The floating toolbar that appears over the current selection, and the
// colour popover it opens.
//
// Modelled on Obsidian Canvas's `.canvas-menu`, measured in a running
// Obsidian: a row of `clickable-icon` buttons in a screen-space container that
// is re-positioned as the camera moves, centred on the selection's bounding
// box and sitting just above it. The button set is Canvas's too — delete,
// colour, focus, group, align — as are the placement law and the colour
// picker's anatomy (six preset dots, a "no colour" dot, and a custom swatch
// that is an `<input type="color">` at zero opacity).
//
// What this toolbar does not have is an overflow button. Every command the
// selection can take is a button, and the two that open something open a
// popover of this module's own making rather than a host menu — see
// `ToolbarMenuControl` for why that distinction is the point.
//
// This class is a renderer: it knows how to draw a toolbar and how to raise
// the events its controls produce, and nothing about boards, selections or
// colours. What the buttons *are* is decided by ui/canvas.ts, which hands one
// of these a `ToolbarModel` and a screen position.
//
// Popout safety: every element is created from the `Document` handed in, never
// the global one (Popout / Multi-window, CLAUDE.md).

import { type BoardIconName, createIcon } from './icons.ts'
import type { ScreenPoint } from '../domain/camera.ts'
import { COLOR_PRESETS, type ColorPreset, customColorInputValue, normalizeHex, resolveColor } from '../domain/color.ts'
import type { ToolbarSize } from '../domain/toolbar.ts'

import { TOOLBAR_MARGIN_PX } from './constants.ts'

const OVERLAY_CLASS = 'topos-whiteboard-overlay'
const TOOLBAR_CLASS = 'topos-whiteboard-toolbar'
const TOOLBAR_HIDDEN_CLASS = 'topos-whiteboard-toolbar-hidden'
/** The host's feedback duration and ease-out curve, mirrored (constants.ts's
 * ARRANGE_ANIMATION_* explains why a Web Animation needs the numbers). */
const TOOLBAR_REVEAL_MS = 120
const TOOLBAR_REVEAL_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)'
const TOOLBAR_BUTTON_CLASS = 'topos-whiteboard-toolbar-button'
/** The popover's chrome (position, panel, shadow); the class beside it says
 * what is inside. */
const POPOVER_CLASS = 'topos-whiteboard-toolbar-popover'
const COLOR_POPOVER_CLASS = 'topos-whiteboard-color-popover'
const MENU_POPOVER_CLASS = 'topos-whiteboard-menu-popover'
const MENU_ITEM_CLASS = 'topos-whiteboard-menu-popover-item'
const MENU_ITEM_LABEL_CLASS = 'topos-whiteboard-menu-popover-label'
const SWATCH_CLASS = 'topos-whiteboard-color-swatch'
const SWATCH_DEFAULT_CLASS = 'topos-whiteboard-color-swatch-default'
const SWATCH_CUSTOM_CLASS = 'topos-whiteboard-color-swatch-custom'
const SWATCH_ACTIVE_CLASS = 'topos-whiteboard-color-swatch-active'
const SWATCH_DOT_CLASS = 'topos-whiteboard-toolbar-swatch-dot'
const SPLIT_CLASS = 'topos-whiteboard-toolbar-split'
const SPLIT_BODY_CLASS = 'topos-whiteboard-toolbar-split-body'
const SPLIT_ARROW_CLASS = 'topos-whiteboard-toolbar-split-arrow'
/** On the toolbar: its popovers open above it rather than below. */
const POPOVERS_ABOVE_CLASS = 'topos-whiteboard-toolbar-popovers-above'

/** Applied to anything that should paint in a node/edge colour; sets
 * `--topos-whiteboard-color` (style.css). Shared by cards, edge paths and the
 * picker's own swatches, so a swatch cannot drift from what picking it does. */
export function colorPresetClass(preset: ColorPreset): string {
  return `topos-whiteboard-color-${preset}`
}

export const COLOR_CUSTOM_PROPERTY = '--topos-whiteboard-color'
/** Marks an element as carrying a colour at all — the switch between the
 * themed and the default look (Obsidian Canvas's `is-themed`). */
export const THEMED_CLASS = 'topos-whiteboard-themed'

/**
 * Paints `el` in `color`, or returns it to the default look when the colour is
 * absent or unrecognized. The single place the colour rules touch the DOM, so
 * a card, an edge path and a swatch can never disagree about what a value
 * looks like.
 */
export function applyColorToElement(el: Element & ElementCSSInlineStyle, color: string | undefined): void {
  for (const preset of COLOR_PRESETS) {
    el.classList.remove(colorPresetClass(preset))
  }
  el.style.removeProperty(COLOR_CUSTOM_PROPERTY)
  const resolved = resolveColor(color)
  switch (resolved.kind) {
    case 'preset':
      el.classList.add(colorPresetClass(resolved.preset), THEMED_CLASS)
      return
    case 'custom':
      el.style.setProperty(COLOR_CUSTOM_PROPERTY, resolved.hex)
      el.classList.add(THEMED_CLASS)
      return
    case 'none':
      el.classList.remove(THEMED_CLASS)
  }
}

export type ToolbarIconName = BoardIconName

export type ToolbarAction = Readonly<{
  kind?: 'action'
  label: string
  icon: ToolbarIconName
  /** Added to the button's own classes — for a button that has to look like
   * the state it acts in (the highlight button drawn in the colour it will
   * highlight with). */
  className?: string
  onSelect: (event: MouseEvent) => void
}>

export type ToolbarColorControl = Readonly<{
  kind: 'color'
  /** Tooltip for the palette button. */
  label: string
  /** Tooltip for the "no colour" swatch. */
  defaultLabel: string
  /** Tooltip per preset, in `COLOR_PRESETS` order. */
  presetLabels: Readonly<Record<ColorPreset, string>>
  /** Tooltip for the custom-colour swatch. */
  customLabel: string
  /** The selection's current colour, or undefined when it has none/disagrees. */
  current: string | undefined
  onPick: (color: string | undefined) => void
}>

export type ToolbarMenuEntry = Readonly<{
  label: string
  icon: ToolbarIconName
  /** Drawn with a check mark, for the state the selection is already in.
   * Only a `list` menu shows it — a row of icons has nowhere to put it. */
  checked?: boolean
  onSelect: () => void
}>

/**
 * A button whose commands are too many for the row but too alike to separate:
 * it opens a popover of its own, anchored under the button.
 *
 * Deliberately not the host's `showMenu`. That is Obsidian's `Menu`, which on
 * desktop is by default the *operating system's* menu — correct where a menu
 * belongs to a right-click, and wrong hanging off a button inside a canvas,
 * where it arrives as a piece of the OS pasted over the board. Obsidian Canvas
 * draws the same line: its own align button forces `setUseNativeMenu(false)`
 * and anchors the result to the button, while its context menu stays native.
 * Drawing it ourselves is also the only way the popover can show which entry
 * is currently in force — which is what a set of named states needs, and a
 * set of named states is all that is left behind a toolbar button now that
 * the one-shot commands are either a single click (tidy) or right-click menu
 * items (align, distribute).
 */
export type ToolbarMenuControl = Readonly<{
  kind: 'menu'
  label: string
  icon: ToolbarIconName
  /** One block per group: a labelled row per entry, with a check on the one
   * in force — what Obsidian's own menus look like. Empty groups are dropped,
   * so a caller can pass a group its current selection does not qualify
   * for. */
  groups: readonly (readonly ToolbarMenuEntry[])[]
}>

/**
 * A row of fixed swatches — a palette that is not the board's (the PDF
 * highlight colours), with no "no colour" and no custom colour, because every
 * value in it has to be one of those listed.
 *
 * Drawn one of two ways. With a `primary` action it is a split button, Word's
 * highlight button: one control whose body does the action in the current
 * swatch and whose narrow arrow opens the row — two targets that read as one
 * thing, because they are one choice (highlight, and in what). Without, it is
 * a single button showing the current swatch, which opens the row.
 */
export type ToolbarSwatchControl = Readonly<{
  kind: 'swatches'
  /** The arrow's tooltip, or the single button's. */
  label: string
  primary?: Readonly<{
    label: string
    icon: ToolbarIconName
    /** Paints the body in the current swatch (the caller's colour class). */
    className?: string
    onSelect: () => void
  }>
  swatches: readonly Readonly<{
    value: string
    label: string
    /** What paints the swatch (the caller's colour class). */
    className: string
  }>[]
  current: string | undefined
  onPick: (value: string) => void
}>

/** One button in the row. The controls that open something are items like any
 * other so their place in the row is the caller's decision, not this class's —
 * the delete button has to be able to sit before them. */
export type ToolbarItem = ToolbarAction | ToolbarColorControl | ToolbarMenuControl | ToolbarSwatchControl

export type ToolbarModel = Readonly<{
  /** Drawn left to right. A control the selection cannot use is simply
   * absent, rather than drawn and inert. */
  items: readonly ToolbarItem[]
}>

export class SelectionToolbar {
  /** Screen-space layer holding the toolbar (and, while it is open, the
   * colour popover). Transparent to the pointer itself so it cannot steal the
   * canvas gestures underneath; its children take pointer events back. */
  private readonly overlayEl: HTMLElement
  private readonly el: HTMLElement
  /** The one popover a toolbar may have open, with the button that owns it —
   * both the colour picker and a menu button hang off this, so opening either
   * closes the other without any of them knowing about the rest. */
  private popover: Readonly<{ el: HTMLElement; button: HTMLElement }> | null = null
  private model: ToolbarModel | null = null
  /** The colour item out of `model.items`, kept aside because the popover and
   * `setCurrentColor` reach for it on every interaction. */
  private color: ToolbarColorControl | null = null
  /** The swatch control whose popover is open, if one is. */
  private swatches: ToolbarSwatchControl | null = null
  /** Set by `hide` and cleared a microtask later: a toolbar hidden and shown
   * again before then was never painted hidden, so `show` has nothing to
   * reveal. */
  private hiddenUnpainted = false
  /** `size`'s answer for the current model. */
  private measured: ToolbarSize | null = null
  /** Where `place` last put the toolbar. */
  private placed: ScreenPoint | null = null

  constructor(
    private readonly doc: Document,
    parent: HTMLElement,
  ) {
    this.overlayEl = doc.createElement('div')
    this.overlayEl.className = OVERLAY_CLASS
    this.el = doc.createElement('div')
    this.el.className = `${TOOLBAR_CLASS} ${TOOLBAR_HIDDEN_CLASS}`
    // A press on the toolbar must not take focus from the card being edited:
    // the toolbar stays up while a card is typed into, and a press that blurred
    // the editor would end the edit — and rebuild this toolbar out from under
    // the click it was in the middle of. A field in a popover (the custom
    // colour) still takes focus as a field should.
    this.el.addEventListener('mousedown', (event) => {
      const target = event.target as Element | null
      if (target?.closest('input, textarea') == null) event.preventDefault()
    })
    this.overlayEl.appendChild(this.el)
    parent.appendChild(this.overlayEl)
  }

  /** The layer the caller can hang other screen-space editing chrome in (the
   * edge-label input), so one `contains` check covers all of it. */
  get overlay(): HTMLElement {
    return this.overlayEl
  }

  /** Whether a pointer event landed on the toolbar or anything else in the
   * overlay — the test ui/canvas.ts uses to keep a click on a button from
   * also being a click on the canvas behind it. */
  contains(node: Node): boolean {
    return this.overlayEl.contains(node)
  }

  /** Shows `model`. `null` empties and hides it. Closes any popover: what it
   * acts on is exactly what just changed.
   *
   * A model drawn the same as the one shown — the toolbar refreshed after
   * every change to the board, about the same selection — keeps the buttons
   * it has: each finds what it does in the model shown when it is clicked
   * (`itemAt`). Built again, a button pressed as the toolbar refreshed was
   * gone by the time it was let go of, and the press was not a click: a
   * group's "expand", pressed as the group landed collapsed, did nothing
   * (measured 2026-11-15). */
  setModel(model: ToolbarModel | null): void {
    this.closePopover()
    const same = model !== null && this.model !== null && sameLook(this.model, model)
    this.model = model
    this.color = null
    for (const item of model?.items ?? []) {
      if (item.kind === 'color') this.color = item
    }
    if (same) {
      if (model.items.length > 0) this.show()
      return
    }
    this.measured = null
    this.el.replaceChildren()
    if (!model || model.items.length === 0) {
      this.hide()
      return
    }
    model.items.forEach((item, index) => {
      switch (item.kind) {
        case 'color': {
          const button = this.appendButton({
            label: item.label,
            icon: 'palette',
            onSelect: () => this.togglePopover(button),
          })
          break
        }
        case 'menu': {
          const button = this.appendButton({
            label: item.label,
            icon: item.icon,
            onSelect: () => {
              const menu = this.itemAt(index, 'menu')
              if (menu) this.togglePopover(button, menu)
            },
          })
          break
        }
        case 'swatches':
          this.appendSwatchControl(item, index)
          break
        default:
          this.appendButton({
            ...item,
            onSelect: (event) => this.itemAt(index, 'action')?.onSelect(event),
          })
      }
    })
    this.show()
  }

  /** The item at `index` of the model shown, if it is of `kind`. */
  private itemAt<K extends NonNullable<ToolbarItem['kind']>>(index: number, kind: K): Extract<ToolbarItem, { kind?: K }> | null {
    const item = this.model?.items[index]
    if (!item || (item.kind ?? 'action') !== kind) return null
    return item as Extract<ToolbarItem, { kind?: K }>
  }

  /**
   * Takes the toolbar off `TOOLBAR_HIDDEN_CLASS`, and — when it was hidden —
   * lets it arrive rather than blink in: a short fade up from a few pixels
   * below. It appears after every drag, every selection, every pan; appearing
   * abruptly at that rate is the flicker a board's chrome is most often
   * accused of. `opacity` and the standalone `translate` property, which
   * composes with the `transform` its placement is written in.
   *
   * Only when the hidden state was ever on screen. A hand-off between two
   * owners of the toolbar's target — the selection clearing as a card's
   * editor opens, and back as it closes — passes through an empty model in
   * the same synchronous call; replaying the arrival there would make a
   * toolbar that never left blink.
   */
  private show(): void {
    if (!this.el.classList.contains(TOOLBAR_HIDDEN_CLASS)) return
    this.el.classList.remove(TOOLBAR_HIDDEN_CLASS)
    if (this.hiddenUnpainted) return
    const win = this.el.ownerDocument.defaultView
    if (!win || win.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return
    }
    this.el.animate(
      [
        { opacity: 0, translate: '0 4px' },
        { opacity: 1, translate: '0 0' },
      ],
      { duration: TOOLBAR_REVEAL_MS, easing: TOOLBAR_REVEAL_EASING },
    )
  }

  private hide(): void {
    if (this.el.classList.contains(TOOLBAR_HIDDEN_CLASS)) return
    this.el.classList.add(TOOLBAR_HIDDEN_CLASS)
    this.hiddenUnpainted = true
    queueMicrotask(() => {
      this.hiddenUnpainted = false
    })
  }

  /** Reflects a colour the caller just applied, without rebuilding the
   * toolbar — picking a second colour from an open popover has to be possible. */
  setCurrentColor(color: string | undefined): void {
    if (!this.color) return
    this.color = { ...this.color, current: color }
    if (this.popover) this.markActiveSwatch()
  }

  /** Measured once for what the toolbar holds (`setModel`), and only while
   * shown — a hidden toolbar has no size, and the caller needs the real one
   * to centre it. Asked every frame the toolbar is placed, where measuring
   * would lay the page out each time. */
  size(): ToolbarSize {
    if (this.measured) return this.measured
    const rect = this.el.getBoundingClientRect()
    const size = { width: rect.width, height: rect.height }
    if (size.width > 0) this.measured = size
    return size
  }

  /** Writes only a place that differs from the last, since it is asked
   * every frame. */
  place(point: ScreenPoint): void {
    if (this.placed?.x === point.x && this.placed.y === point.y) return
    this.placed = point
    this.el.style.transform = `translate(${point.x}px, ${point.y}px)`
  }

  /** Opens popovers above the row instead of under it — for a toolbar
   * sitting above what it acts on, where a popover hanging down would cover
   * the very thing it is about to change. */
  setPopoversAbove(above: boolean): void {
    this.el.classList.toggle(POPOVERS_ABOVE_CLASS, above)
  }

  /** Hides the toolbar without forgetting what is in it — what a drag or a
   * camera gesture does, exactly as Obsidian Canvas hides its own menu for the
   * duration. */
  setSuppressed(suppressed: boolean): void {
    if (!this.model) return
    if (suppressed) {
      this.closePopover()
      this.hide()
      return
    }
    this.show()
  }

  closePopover(): void {
    this.swatches = null
    if (!this.popover) return
    this.popover.el.remove()
    this.popover.button.classList.remove('topos-is-active')
    this.popover = null
  }

  get popoverOpen(): boolean {
    return this.popover !== null
  }

  destroy(): void {
    this.closePopover()
    this.overlayEl.remove()
  }

  // -- internals ----------------------------------------------------------

  private appendButton(action: ToolbarAction): HTMLElement {
    const button = this.createButton(action)
    this.el.appendChild(button)
    return button
  }

  private appendSwatchControl(control: ToolbarSwatchControl, index: number): void {
    const shownControl = () => this.itemAt(index, 'swatches')
    const primary = control.primary
    if (!primary) {
      const button = this.doc.createElement('button')
      button.className = `topos-whiteboard-icon-button ${TOOLBAR_BUTTON_CLASS}`
      button.type = 'button'
      button.setAttribute('aria-label', control.label)
      const dot = this.doc.createElement('span')
      const current = control.swatches.find((swatch) => swatch.value === control.current)
      dot.className = `${SWATCH_DOT_CLASS}${current ? ` ${current.className}` : ''}`
      button.appendChild(dot)
      button.addEventListener('click', (event) => {
        event.preventDefault()
        const shown = shownControl()
        if (shown) this.togglePopover(button, shown)
      })
      this.el.appendChild(button)
      return
    }
    const group = this.doc.createElement('div')
    group.className = SPLIT_CLASS
    group.appendChild(
      this.createButton({
        ...primary,
        className: `${SPLIT_BODY_CLASS}${primary.className ? ` ${primary.className}` : ''}`,
        onSelect: () => shownControl()?.primary?.onSelect(),
      }),
    )
    const arrow = this.createButton({
      label: control.label,
      icon: 'chevron-down',
      className: SPLIT_ARROW_CLASS,
      onSelect: () => {
        const shown = shownControl()
        if (shown) this.togglePopover(arrow, shown, group)
      },
    })
    group.appendChild(arrow)
    this.el.appendChild(group)
  }

  private createButton(action: ToolbarAction): HTMLElement {
    const button = this.doc.createElement('button')
    // `clickable-icon` is Obsidian's own icon-button treatment (hover, active
    // and focus states, icon sizing) — the same class its Canvas menu uses.
    // The yolo- class beside it is what this stylesheet is allowed to target.
    button.className = `topos-whiteboard-icon-button ${TOOLBAR_BUTTON_CLASS}${action.className ? ` ${action.className}` : ''}`
    button.type = 'button'
    button.setAttribute('aria-label', action.label)
    button.appendChild(createIcon(this.doc, action.icon))
    button.addEventListener('click', (event) => {
      event.preventDefault()
      action.onSelect(event)
    })
    return button
  }

  /**
   * Opens `button`'s popover, or closes whatever is open. One popover at a
   * time is the whole rule: a second click on the same button closes it, and a
   * click on a different one replaces it.
   */
  private togglePopover(
    button: HTMLElement,
    control?: ToolbarMenuControl | ToolbarSwatchControl,
    /** What the popover hangs from, when that is more than the button — a
     * split button's row belongs to the whole control, not its arrow. */
    anchor: HTMLElement = button,
  ): void {
    const wasOpen = this.popover?.button === button
    this.closePopover()
    if (wasOpen) return

    const menu = control?.kind === 'menu' ? control : undefined
    const popover = this.doc.createElement('div')
    popover.className = `${POPOVER_CLASS} ${menu ? MENU_POPOVER_CLASS : COLOR_POPOVER_CLASS}`
    if (menu) this.fillMenuPopover(popover, menu)
    else if (control?.kind === 'swatches') {
      this.fillSwatchPopover(popover, control)
    } else if (!this.fillColorPopover(popover)) return

    this.el.appendChild(popover)
    this.positionPopover(popover, anchor)
    this.popover = { el: popover, button }
    button.classList.add('topos-is-active')
    if (!menu) this.markActiveSwatch()
  }

  private fillSwatchPopover(popover: HTMLElement, control: ToolbarSwatchControl): void {
    this.swatches = control
    for (const swatch of control.swatches) {
      this.appendSwatch(popover, {
        label: swatch.label,
        extraClass: swatch.className,
        value: swatch.value,
      })
    }
  }

  /**
   * Hangs the popover under the button that owns it — with several buttons
   * able to open one, where it hangs from is the only thing saying which
   * button it belongs to — then pulls it back inside the board if that would
   * leave it hanging off the edge.
   */
  private positionPopover(popover: HTMLElement, button: HTMLElement): void {
    const anchor = button.offsetLeft
    popover.style.left = `${anchor}px`
    const bounds = this.overlayEl.getBoundingClientRect()
    const rect = popover.getBoundingClientRect()
    const min = bounds.left + TOOLBAR_MARGIN_PX
    const max = bounds.right - TOOLBAR_MARGIN_PX - rect.width
    // `max` is below `min` only on a board narrower than the popover, where
    // the left edge is the better of the two failures.
    const clamped = Math.max(min, Math.min(rect.left, Math.max(min, max)))
    if (clamped !== rect.left) {
      popover.style.left = `${anchor + (clamped - rect.left)}px`
    }
  }

  private fillColorPopover(popover: HTMLElement): boolean {
    const color = this.color
    if (!color) return false
    this.appendSwatch(popover, {
      label: color.defaultLabel,
      extraClass: SWATCH_DEFAULT_CLASS,
      value: undefined,
    })
    for (const preset of COLOR_PRESETS) {
      this.appendSwatch(popover, {
        label: color.presetLabels[preset],
        extraClass: colorPresetClass(preset),
        value: preset,
      })
    }
    this.appendCustomSwatch(popover, color)
    return true
  }

  /** One labelled item per entry. Selecting closes the popover: these
   * commands change
   * what is selected or how it is drawn, so leaving it open would leave it
   * describing a board that has moved on. */
  private fillMenuPopover(popover: HTMLElement, menu: ToolbarMenuControl): void {
    for (const group of menu.groups) {
      for (const entry of group) {
        popover.appendChild(this.createMenuItem(entry))
      }
    }
  }

  /** Icon, label, and a check on the state that is already in force —
   * Obsidian's own menu item, drawn in this popover so it can hang off the
   * button rather than off the pointer. */
  private createMenuItem(entry: ToolbarMenuEntry): HTMLElement {
    const button = this.doc.createElement('button')
    button.className = MENU_ITEM_CLASS
    button.type = 'button'
    // The states are mutually exclusive, and the one in force reads as the
    // pressed one — the check mark beside it, said out loud.
    button.setAttribute('aria-pressed', String(Boolean(entry.checked)))
    button.appendChild(createIcon(this.doc, entry.icon))
    const label = this.doc.createElement('span')
    label.className = MENU_ITEM_LABEL_CLASS
    label.textContent = entry.label
    button.appendChild(label)
    if (entry.checked) button.appendChild(createIcon(this.doc, 'check'))
    this.bindMenuEntry(button, entry)
    return button
  }

  private bindMenuEntry(button: HTMLElement, entry: ToolbarMenuEntry): void {
    button.addEventListener('click', (event) => {
      event.preventDefault()
      this.closePopover()
      entry.onSelect()
    })
  }

  private appendSwatch(
    popover: HTMLElement,
    options: Readonly<{
      label: string
      extraClass: string
      value: string | undefined
    }>,
  ): HTMLElement {
    const swatch = this.doc.createElement('button')
    swatch.className = `${SWATCH_CLASS} ${options.extraClass}`
    swatch.type = 'button'
    swatch.setAttribute('aria-label', options.label)
    swatch.dataset.color = options.value ?? ''
    swatch.addEventListener('click', (event) => {
      event.preventDefault()
      if (this.swatches) {
        if (options.value !== undefined) this.swatches.onPick(options.value)
        return
      }
      this.color?.onPick(options.value)
    })
    popover.appendChild(swatch)
    return swatch
  }

  /**
   * The custom swatch is a transparent `<input type="color">` sitting on a
   * rainbow dot — Obsidian Canvas's own construction, and the least machinery
   * that gets a real colour picker: the platform's own, with no popover of our
   * making to position, dismiss or make keyboard-reachable.
   *
   * `change` rather than `input`: a native picker streams `input` as the user
   * drags through the spectrum, and every one of those would be a board write
   * and an undo step. `change` fires once, on commit.
   */
  private appendCustomSwatch(popover: HTMLElement, control: ToolbarColorControl): void {
    const swatch = this.doc.createElement('label')
    swatch.className = `${SWATCH_CLASS} ${SWATCH_CUSTOM_CLASS}`
    swatch.setAttribute('aria-label', control.customLabel)
    const input = this.doc.createElement('input')
    input.type = 'color'
    input.value = customColorInputValue(control.current)
    input.addEventListener('change', () => {
      const hex = normalizeHex(input.value)
      if (hex) this.color?.onPick(hex)
    })
    swatch.appendChild(input)
    popover.appendChild(swatch)
  }

  private markActiveSwatch(): void {
    const popover = this.popover?.el
    if (!popover) return
    if (this.swatches) {
      const current = this.swatches.current
      for (const swatch of Array.from(popover.children)) {
        swatch.classList.toggle(SWATCH_ACTIVE_CLASS, (swatch as HTMLElement).dataset.color === current)
      }
      return
    }
    const current = this.color?.current
    const resolved = resolveColor(current)
    // `null` = no plain swatch can match, which is the custom case: the empty
    // string belongs to the "no colour" swatch alone.
    const activeValue = resolved.kind === 'preset' ? resolved.preset : resolved.kind === 'none' ? '' : null
    for (const swatch of Array.from(popover.children)) {
      const isCustom = swatch.classList.contains(SWATCH_CUSTOM_CLASS)
      const matches = isCustom ? resolved.kind === 'custom' : activeValue !== null && (swatch as HTMLElement).dataset.color === activeValue
      swatch.classList.toggle(SWATCH_ACTIVE_CLASS, matches)
      if (isCustom && resolved.kind === 'custom') {
        ;(swatch as HTMLElement).style.setProperty(COLOR_CUSTOM_PROPERTY, resolved.hex)
      } else if (isCustom) {
        ;(swatch as HTMLElement).style.removeProperty(COLOR_CUSTOM_PROPERTY)
      }
    }
  }
}

/** Whether two models draw the same buttons, in the same order: what each
 * shows — its kind, label, icon and classes, and the swatch a swatch button
 * shows — leaving out what they do. */
function sameLook(a: ToolbarModel, b: ToolbarModel): boolean {
  return (
    a.items.length === b.items.length &&
    a.items.every((item, index) => {
      const other = b.items[index]
      return other !== undefined && lookOf(item) === lookOf(other)
    })
  )
}

function lookOf(item: ToolbarItem): string {
  switch (item.kind) {
    case 'color':
      return JSON.stringify(['color', item.label])
    case 'menu':
      return JSON.stringify(['menu', item.label, item.icon])
    case 'swatches':
      return JSON.stringify([
        'swatches',
        item.label,
        item.primary
          ? [item.primary.label, item.primary.icon, item.primary.className]
          : item.swatches.find((swatch) => swatch.value === item.current)?.className,
      ])
    default:
      return JSON.stringify(['action', item.label, item.icon, item.className])
  }
}
