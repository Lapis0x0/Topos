import { Annotation, EditorSelection, Prec, StateEffect, StateField, type EditorState, type Extension, type Range } from '@codemirror/state'
import {
  Decoration,
  EditorView,
  layer,
  RectangleMarker,
  WidgetType,
  type DecorationSet,
  type LayerMarker,
  type ViewUpdate,
} from '@codemirror/view'
import { iconPath, type IconName } from '@topos/ui'
import { textRects } from './candidate.ts'
import { EDGE, heightOf, mergeLines, outlineOf, stretch, type Outline, type Rect } from './surface.ts'

export type Phase = 'resizing' | 'waiting' | 'streaming' | 'settling' | 'review'

/** A rewrite as it is drawn. Sizes are in pixels on screen, which a board may have scaled. */
export interface RewriteVisual {
  readonly id: string
  readonly from: number
  readonly to: number
  readonly phase: Phase
  readonly kind: 'instruction' | 'length'
  /** What stands in place of the original, or null while the original itself shows. */
  readonly shown: string | null
  /** What has come of the new text, over the place it will go. */
  readonly incoming: string
  /** The target height and length, by the original's. */
  readonly targetHeight: number
  readonly ratio: number
  /** The room kept below the text; `scale` turns it into the editor's own pixels. */
  readonly reserve: number
  readonly scale: number
  /** The surface held while the model writes, so that it does not jump with each word; and how much the text outgrew it. */
  readonly held: readonly Rect[] | null
  readonly overflow: number
}

export interface RewriteControls {
  draw(dom: HTMLElement, view: EditorView, text: string, whole: boolean): () => void
  words: {
    stop: () => string
    accept: () => string
    reject: () => string
    original: () => string
    handle: () => string
    length: (ratio: number) => string
  }
  stop(id: string): void
  accept(id: string): void
  reject(id: string): void
  toggleOriginal(id: string): void
  showsOriginal(id: string): boolean
  drag: {
    start(id: string, y: number): void
    move(id: string, y: number): void
    finish(id: string, y: number): void
    cancel(id: string): void
  }
}

export const setRewrites = StateEffect.define<readonly RewriteVisual[]>()
/** A change made by accepting a rewrite: it is not one that gets in its way. */
export const ownChange = Annotation.define<string>()

const HANDLE_EXTENSION = 5
const HANDLE_WIDTH = 64
const ACTION = 26
const ACTION_GAP = 10

/** Whether the rewrite takes whole lines, and can be drawn as blocks of their own. */
export function takesWholeLines(state: EditorState, { from, to }: { from: number; to: number }): boolean {
  return state.doc.lineAt(from).from === from && state.doc.lineAt(to).to === to
}

class ShownWidget extends WidgetType {
  private clean?: () => void

  constructor(
    private readonly controls: RewriteControls,
    readonly id: string,
    readonly text: string,
    readonly whole: boolean,
    readonly covered: boolean,
  ) {
    super()
  }

  override eq(other: ShownWidget) {
    return other.id === this.id && other.text === this.text && other.whole === this.whole && other.covered === this.covered
  }

  override toDOM(view: EditorView): HTMLElement {
    const dom = document.createElement(this.whole ? 'div' : 'span')
    dom.className = 'topos-writing-candidate'
    dom.dataset.rewrite = this.id
    dom.toggleAttribute('data-whole', this.whole)
    dom.toggleAttribute('data-covered', this.covered)
    this.clean = this.controls.draw(dom, view, this.text, this.whole)
    dom.classList.add('topos-writing-candidate')
    return dom
  }

  override destroy() {
    this.clean?.()
  }

  override ignoreEvent() {
    return true
  }
}

class SpacerWidget extends WidgetType {
  constructor(
    readonly height: number,
    readonly phase: Phase,
  ) {
    super()
  }

  override eq(other: SpacerWidget) {
    return other.height === this.height && other.phase === this.phase
  }

  override updateDOM(dom: HTMLElement): boolean {
    if (!dom.classList.contains('topos-writing-rewrite-spacer')) return false
    dom.dataset.phase = this.phase
    dom.style.height = `${this.height}px`
    return true
  }

  override toDOM(view: EditorView): HTMLElement {
    const dom = document.createElement('div')
    dom.className = 'topos-writing-rewrite-spacer'
    this.updateDOM(dom)
    if (typeof ResizeObserver === 'function') {
      const observer = new ResizeObserver(() => view.requestMeasure())
      observer.observe(dom)
      observers.set(dom, observer)
    }
    return dom
  }

  override get estimatedHeight() {
    return this.height
  }

  override destroy(dom: HTMLElement) {
    observers.get(dom)?.disconnect()
    observers.delete(dom)
  }

  override ignoreEvent() {
    return true
  }
}

const observers = new WeakMap<HTMLElement, ResizeObserver>()

interface FieldValue {
  rewrites: readonly RewriteVisual[]
  decorations: DecorationSet
  /** What is replaced on screen, which the caret steps over. */
  replaced: DecorationSet
}

const EMPTY: FieldValue = { rewrites: [], decorations: Decoration.none, replaced: Decoration.none }

function decorate(controls: RewriteControls, rewrites: readonly RewriteVisual[], state: EditorState): FieldValue {
  if (rewrites.length === 0) return EMPTY
  const ranges: Range<Decoration>[] = []
  const replaced: Range<Decoration>[] = []
  for (const rewrite of rewrites) {
    const { id, from, to, phase, shown } = rewrite
    const reserve = rewrite.reserve / rewrite.scale
    const covered = phase === 'streaming'
    if (shown !== null) {
      const whole = takesWholeLines(state, rewrite)
      const range = Decoration.replace({ widget: new ShownWidget(controls, id, shown, whole, covered), block: whole }).range(from, to)
      ranges.push(range)
      replaced.push(range)
    } else if (covered) ranges.push(Decoration.mark({ class: 'topos-writing-rewrite-covered' }).range(from, to))
    const line = state.doc.lineAt(to)
    // what the editor draws for a marker, such as a bullet, is no part of the text a mark is around
    for (let at = state.doc.lineAt(from).number; covered && at <= line.number; at++) {
      const each = state.doc.line(at)
      if (each.from >= from && each.to <= to) ranges.push(Decoration.line({ class: 'topos-writing-rewrite-covered' }).range(each.from))
    }
    if (covered && to < line.to) ranges.push(Decoration.mark({ class: 'topos-writing-rewrite-covered' }).range(to, line.to))
    if (reserve <= 0.5) continue
    ranges.push(Decoration.widget({ widget: new SpacerWidget(reserve, phase), block: true, side: 1 }).range(line.to))
    // what follows in the same line goes down with the end of the surface
    if (to < line.to)
      ranges.push(
        Decoration.mark({ class: 'topos-writing-rewrite-after', attributes: { style: `--topos-writing-reserve: ${reserve}px` } }).range(
          to,
          line.to,
        ),
      )
  }
  return { rewrites, decorations: Decoration.set(ranges, true), replaced: Decoration.set(replaced, true) }
}

/** The corner a layer measures from, on screen. */
function layerBase(view: EditorView): { left: number; top: number } {
  const rect = view.scrollDOM.getBoundingClientRect()
  return { left: rect.left - view.scrollDOM.scrollLeft * view.scaleX, top: rect.top - view.scrollDOM.scrollTop * view.scaleY }
}

/** The text column, on screen. */
export function columnOf(view: EditorView): { left: number; right: number } {
  const content = view.contentDOM.getBoundingClientRect()
  const line = view.contentDOM.querySelector<HTMLElement>('.cm-line')
  const style = line && getComputedStyle(line)
  const outer = getComputedStyle(view.contentDOM)
  const px = (value: string | undefined) => (Number.parseFloat(value ?? '') || 0) * view.scaleX
  return {
    left: content.left + px(outer.paddingLeft) + px(style?.paddingLeft) + Math.min(0, px(style?.textIndent)),
    right: content.right - px(outer.paddingRight) - px(style?.paddingRight),
  }
}

/** Whether a rendered text is more than one paragraph or heading. */
function hasBlocks(element: HTMLElement): boolean {
  const blocks = [...element.children].filter(({ tagName }) => /^(P|H\d|UL|OL|TABLE|BLOCKQUOTE|PRE|DIV)$/.test(tagName))
  return blocks.length > 1 || (blocks.length === 1 && !/^(P|H\d)$/.test(blocks[0]!.tagName))
}

/** The lines of what shows in place of a rewrite now, in layer coordinates. */
export function linesOf(view: EditorView, rewrite: Pick<RewriteVisual, 'id' | 'from' | 'to' | 'phase' | 'shown' | 'incoming'>): Rect[] {
  const base = layerBase(view)
  const element =
    rewrite.phase === 'streaming'
      ? view.dom.querySelector<HTMLElement>(`[data-rewrite-incoming="${rewrite.id}"]`)
      : rewrite.shown === null
        ? null
        : view.dom.querySelector<HTMLElement>(`[data-rewrite="${rewrite.id}"]`)
  if (element) {
    const lines = mergeLines(textRects(element, base))
    if (!hasBlocks(element)) return lines
    // the text of several blocks begins and ends anywhere: the surface takes the column, list markers and all
    const { left, right } = columnOf(view)
    return lines.map((line) => ({ ...line, left: left - base.left, width: right - left }))
  }
  return mergeLines(
    RectangleMarker.forRange(view, '', EditorSelection.range(rewrite.from, rewrite.to)).map(({ left, top, width, height }) => ({
      left,
      top,
      width: width ?? 1,
      height,
    })),
  )
}

/** The surface of a rewrite: around `lines`, with `reserve` more pixels below them. */
export function surfaceOf(
  view: EditorView,
  { kind, to }: Pick<RewriteVisual, 'kind' | 'to'>,
  lines: readonly Rect[],
  reserve: number,
  textFollows = view.state.sliceDoc(to, view.state.doc.lineAt(to).to).trim().length > 0,
): Rect[] {
  const base = layerBase(view)
  const column = columnOf(view)
  return stretch(
    lines,
    reserve + (kind === 'length' ? HANDLE_EXTENSION : 0),
    { left: column.left - base.left, right: column.right - base.left },
    { lineHeight: view.defaultLineHeight * view.scaleY, textFollows },
  )
}

function outlineFor(view: EditorView, rewrite: RewriteVisual): Outline | null {
  const { phase, held, overflow, reserve } = rewrite
  if (held && phase === 'waiting') return outlineOf(held)
  if (held && phase === 'streaming') {
    // the new text may run to the end of the line: what follows there is hidden until it is known where that goes
    const last = held.at(-1)!
    const right = columnOf(view).right - layerBase(view).left
    const open = [...held.slice(0, -1), { ...last, width: Math.max(last.width, right - last.left) }]
    return outlineOf(overflow > EDGE ? surfaceOf(view, { ...rewrite, kind: 'instruction' }, open, overflow, false) : open)
  }
  return outlineOf(surfaceOf(view, rewrite, linesOf(view, rewrite), reserve))
}

const SVG = 'http://www.w3.org/2000/svg'
const svg = <K extends keyof SVGElementTagNameMap>(name: K, attributes: Record<string, string> = {}): SVGElementTagNameMap[K] => {
  const element = document.createElementNS(SVG, name)
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value)
  return element
}

/** The text as it comes: laid out on the column it will be in, from where the original starts. */
interface IncomingText {
  text: string
  left: number
  top: number
  width: number
  indent: number
  font: string
  letterSpacing: string
}

/** The surface behind the text, and over the place the original holds, the text as it comes. */
class SurfaceMarker implements LayerMarker {
  constructor(
    readonly id: string,
    readonly phase: Phase,
    readonly outline: Outline,
    readonly incoming: IncomingText | null,
  ) {}

  eq(other: LayerMarker): boolean {
    return (
      other instanceof SurfaceMarker &&
      other.id === this.id &&
      other.phase === this.phase &&
      JSON.stringify(other.outline) === JSON.stringify(this.outline) &&
      JSON.stringify(other.incoming) === JSON.stringify(this.incoming)
    )
  }

  draw(): HTMLElement {
    const element = document.createElement('div')
    element.className = 'topos-writing-surface'
    element.dataset.surface = this.id
    const picture = svg('svg')
    const sheen = `topos-writing-sheen-${this.id}`
    const gradient = svg('linearGradient', { id: sheen, x1: '-0.45', x2: '-0.05', y1: '0', y2: '0' })
    for (const [attributeName, values] of [
      ['x1', '-0.45;1.15'],
      ['x2', '-0.05;1.55'],
    ] as const)
      gradient.append(svg('animate', { attributeName, values, dur: '1.6s', begin: '250ms', repeatCount: 'indefinite' }))
    for (const [offset, opacity] of [
      ['0%', '0'],
      ['50%', '0.2'],
      ['100%', '0'],
    ] as const)
      gradient.append(svg('stop', { offset, 'stop-opacity': opacity }))
    const defs = svg('defs')
    defs.append(gradient)
    picture.append(defs, svg('path', { 'data-part': 'fill' }), svg('path', { 'data-part': 'sheen', fill: `url(#${sheen})` }))
    element.append(picture)
    if (this.incoming) {
      const box = document.createElement('div')
      box.dataset.part = 'incoming'
      const text = document.createElement('span')
      text.dataset.rewriteIncoming = this.id
      box.append(text)
      element.append(box)
    }
    this.adjust(element)
    return element
  }

  update(element: HTMLElement, previous: LayerMarker): boolean {
    if (!(previous instanceof SurfaceMarker) || previous.id !== this.id || !previous.incoming !== !this.incoming) return false
    this.adjust(element)
    return true
  }

  private adjust(element: HTMLElement): void {
    const { left, top, width, height, path } = this.outline
    element.dataset.phase = this.phase
    Object.assign(element.style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` })
    for (const shape of element.querySelectorAll('path')) shape.setAttribute('d', path)
    const box = element.querySelector<HTMLElement>('[data-part="incoming"]')
    if (!box || !this.incoming) return
    const { text, left: from, top: above, width: column, indent, font, letterSpacing } = this.incoming
    Object.assign(box.style, { left: `${from}px`, top: `${above}px`, width: `${column}px` })
    box.style.font = font
    box.style.letterSpacing = letterSpacing
    box.style.textIndent = `${indent}px`
    this.reveal(box.firstElementChild as HTMLElement, text)
  }

  /** Each piece comes in softly, and then is plain text like the rest. */
  private reveal(element: HTMLElement, text: string): void {
    const before = element.textContent ?? ''
    if (!text.startsWith(before)) return void (element.textContent = text)
    if (text.length === before.length) return
    const piece = document.createElement('span')
    piece.textContent = text.slice(before.length)
    element.append(piece)
    const settle = (node: Element) => {
      if (node.isConnected) node.replaceWith(node.textContent ?? '')
      element.normalize()
    }
    piece.addEventListener('animationend', () => settle(piece), { once: true })
    if (element.childElementCount > 4) settle(element.firstElementChild!)
  }
}

interface Button {
  name: 'stop' | 'reject' | 'original' | 'accept'
  icon: IconName | { path: string }
  label: string
  pressed?: boolean
  run(): void
}

class ControlsMarker implements LayerMarker {
  constructor(
    readonly id: string,
    readonly left: number,
    readonly top: number,
    /** Beside the surface; none where there is no room, as in a card, and the buttons go in a row below it. */
    readonly rail: { top: number; height: number } | null,
    readonly buttons: readonly Button[],
  ) {}

  private get key() {
    return JSON.stringify([this.id, this.left, this.top, this.rail, this.buttons.map(({ name, label, pressed }) => [name, label, pressed])])
  }

  eq(other: LayerMarker): boolean {
    return other instanceof ControlsMarker && other.key === this.key
  }

  draw(): HTMLElement {
    const element = document.createElement('div')
    element.className = 'topos-writing-rewrite-controls'
    element.setAttribute('role', 'group')
    for (const { name, icon, label, pressed, run } of this.buttons) {
      const button = document.createElement('button')
      button.type = 'button'
      button.dataset.do = name
      button.title = label
      button.setAttribute('aria-label', label)
      if (pressed !== undefined) button.setAttribute('aria-pressed', String(pressed))
      const picture = svg('svg', { viewBox: '0 0 24 24', width: '14', height: '14', 'aria-hidden': 'true' })
      picture.append(svg('path', { d: iconPath(icon) }))
      button.append(picture)
      button.addEventListener('mousedown', (event) => event.preventDefault())
      button.addEventListener('click', run)
      element.append(button)
    }
    this.place(element)
    return element
  }

  update(element: HTMLElement, previous: LayerMarker): boolean {
    if (!(previous instanceof ControlsMarker) || previous.id !== this.id) return false
    if (previous.buttons.length !== this.buttons.length || previous.buttons.some(({ name }, index) => name !== this.buttons[index]!.name))
      return false
    this.buttons.forEach(({ pressed }, index) => {
      if (pressed !== undefined) element.children[index]!.setAttribute('aria-pressed', String(pressed))
    })
    this.place(element)
    return true
  }

  private place(element: HTMLElement): void {
    element.style.left = `${this.left}px`
    element.style.top = `${this.top}px`
    element.toggleAttribute('data-row', this.rail === null)
    if (!this.rail) return
    element.style.setProperty('--topos-writing-rail-top', `${this.rail.top}px`)
    element.style.setProperty('--topos-writing-rail-height', `${this.rail.height}px`)
  }
}

class HandleMarker implements LayerMarker {
  constructor(
    readonly id: string,
    readonly left: number,
    readonly top: number,
    readonly phase: Phase,
    readonly readout: string,
    readonly label: string,
    /** How wide the line is that shows where a shorter text would end; none for a longer one. */
    readonly guide: number | null,
    private readonly drag: RewriteControls['drag'],
  ) {}

  eq(other: LayerMarker): boolean {
    return (
      other instanceof HandleMarker &&
      other.id === this.id &&
      other.left === this.left &&
      other.top === this.top &&
      other.phase === this.phase &&
      other.readout === this.readout &&
      other.guide === this.guide
    )
  }

  draw(): HTMLElement {
    const element = document.createElement('div')
    element.className = 'topos-writing-length'
    const readout = document.createElement('span')
    readout.dataset.part = 'readout'
    const handle = document.createElement('button')
    handle.type = 'button'
    handle.className = 'topos-writing-length-handle'
    handle.setAttribute('aria-label', this.label)
    handle.addEventListener('mousedown', (event) => event.preventDefault())
    handle.addEventListener('pointerdown', (event) => {
      event.preventDefault()
      handle.setPointerCapture(event.pointerId)
      this.drag.start(this.id, event.clientY)
      const move = (to: PointerEvent) => this.drag.move(this.id, to.clientY)
      const end = (to: PointerEvent) => {
        handle.removeEventListener('pointermove', move)
        handle.removeEventListener('pointerup', end)
        handle.removeEventListener('pointercancel', end)
        if (to.type === 'pointerup') this.drag.finish(this.id, to.clientY)
        else this.drag.cancel(this.id)
      }
      handle.addEventListener('pointermove', move)
      handle.addEventListener('pointerup', end)
      handle.addEventListener('pointercancel', end)
    })
    element.append(readout, handle)
    this.adjust(element)
    return element
  }

  update(element: HTMLElement, previous: LayerMarker): boolean {
    if (!(previous instanceof HandleMarker) || previous.id !== this.id) return false
    this.adjust(element)
    return true
  }

  private adjust(element: HTMLElement): void {
    element.dataset.phase = this.phase
    element.style.left = `${this.left}px`
    element.style.top = `${this.top}px`
    element.toggleAttribute('data-shorter', this.guide !== null)
    element.style.setProperty('--topos-writing-guide', `${this.guide ?? 0}px`)
    element.firstElementChild!.textContent = this.readout
    ;(element.lastElementChild as HTMLButtonElement).disabled = this.phase !== 'resizing' && this.phase !== 'review'
  }
}

const STOP: Button['icon'] = { path: 'M7 7h10v10H7z' }

/** How rewrites are drawn: over the original while they come, in its place once they are there, with what to do about them beside it. */
export function rewriteView(controls: RewriteControls): { extension: Extension; of(state: EditorState): readonly RewriteVisual[] } {
  const field = StateField.define<FieldValue>({
    create: () => EMPTY,
    update(value, transaction) {
      for (const effect of transaction.effects) if (effect.is(setRewrites)) return decorate(controls, effect.value, transaction.state)
      if (!transaction.docChanged || value.rewrites.length === 0) return value
      const moved = value.rewrites.map((rewrite) => {
        const from = transaction.changes.mapPos(rewrite.from, 1)
        return { ...rewrite, from, to: Math.max(from, transaction.changes.mapPos(rewrite.to, -1)) }
      })
      // one whose original went with the change is dropped by the controller right after
      return decorate(
        controls,
        moved.filter(({ from, to }) => from < to),
        transaction.state,
      )
    },
    provide: (self) => [
      EditorView.decorations.from(self, (value) => value.decorations),
      EditorView.atomicRanges.of((view) => view.state.field(self, false)?.replaced ?? Decoration.none),
    ],
  })
  const of = (state: EditorState) => state.field(field, false)?.rewrites ?? []
  const redraw = (update: ViewUpdate) =>
    update.geometryChanged ||
    update.viewportChanged ||
    update.transactions.some((transaction) => transaction.effects.some((effect) => effect.is(setRewrites)))

  const incomingOf = (view: EditorView, { incoming, held }: RewriteVisual, outline: Outline): IncomingText => {
    const base = layerBase(view)
    const column = columnOf(view)
    const style = getComputedStyle(view.contentDOM)
    const size = Number.parseFloat(style.fontSize) * view.scaleX
    const line = (Number.parseFloat(style.lineHeight) || Number.parseFloat(style.fontSize) * 1.8) * view.scaleY
    const first = held?.[0] ?? outline
    return {
      text: incoming,
      left: column.left - base.left - outline.left,
      // the rectangles are as tall as the letters, a line as its leading
      top: Math.min(0, (first.height - line) / 2),
      width: column.right - column.left,
      indent: Math.max(0, first.left - (column.left - base.left)),
      font: `${style.fontStyle} ${style.fontWeight} ${size}px/${line}px ${style.fontFamily}`,
      letterSpacing: style.letterSpacing,
    }
  }

  const surfaces = (view: EditorView) =>
    of(view.state).flatMap((rewrite) => {
      const outline = outlineFor(view, rewrite)
      if (!outline) return []
      const incoming = rewrite.phase === 'streaming' && rewrite.incoming ? incomingOf(view, rewrite, outline) : null
      return [new SurfaceMarker(rewrite.id, rewrite.phase, outline, incoming)]
    })

  const actions = (view: EditorView) => {
    const base = layerBase(view)
    const column = columnOf(view)
    const shown = view.scrollDOM.getBoundingClientRect()
    return of(view.state).flatMap((rewrite): LayerMarker[] => {
      const outline = outlineFor(view, rewrite)
      if (!outline) return []
      const { id, phase } = rewrite
      const markers: LayerMarker[] = []
      if (rewrite.kind === 'length') {
        const lines = linesOf(view, rewrite)
        const height = heightOf(lines)
        const top = lines[0]?.top ?? outline.top
        const shorter = rewrite.reserve <= EDGE && rewrite.targetHeight < height - 1
        const last = lines.at(-1) ?? outline
        markers.push(
          new HandleMarker(
            id,
            Math.min(last.left + last.width, (column.left + column.right) / 2 - base.left) - HANDLE_WIDTH / 2,
            shorter ? top + rewrite.targetHeight + HANDLE_EXTENSION : outline.top + outline.height,
            phase,
            controls.words.length(rewrite.ratio),
            controls.words.handle(),
            shorter ? outline.width : null,
            controls.drag,
          ),
        )
      }
      if (phase === 'resizing') return markers
      const buttons: Button[] =
        phase === 'review'
          ? [
              { name: 'reject', icon: 'close', label: controls.words.reject(), run: () => controls.reject(id) },
              {
                name: 'original',
                icon: 'history',
                label: controls.words.original(),
                pressed: controls.showsOriginal(id),
                run: () => controls.toggleOriginal(id),
              },
              { name: 'accept', icon: 'check', label: controls.words.accept(), run: () => controls.accept(id) },
            ]
          : [{ name: 'stop', icon: STOP, label: controls.words.stop(), run: () => controls.stop(id) }]
      // level with the first line, whatever the height: showing the original must not move the button that does it
      const beside = column.right + 12 + ACTION <= shown.right
      const row = buttons.length * (ACTION + ACTION_GAP) - ACTION_GAP
      const top = Math.max(6, outline.top + (view.defaultLineHeight * view.scaleY * 0.7 - ACTION) / 2)
      markers.push(
        new ControlsMarker(
          id,
          beside ? column.right + 12 - base.left : Math.max(6, column.right - row - base.left),
          beside ? top : outline.top + outline.height + 6,
          beside ? { top: outline.top - top, height: outline.height } : null,
          buttons,
        ),
      )
      return markers
    })
  }

  return {
    of,
    extension: [
      Prec.highest(field),
      // beside a new text of several lines the caret would be as tall as all of it
      EditorView.editorAttributes.compute([field, 'selection'], (state): Record<string, string> => {
        const { head } = state.selection.main
        const beside = state.field(field).rewrites.some(({ from, to, shown }) => shown !== null && head >= from && head <= to)
        return beside ? { 'data-rewrite-caret': '' } : {}
      }),
      layer({ above: false, class: 'topos-writing-surfaces', update: redraw, markers: surfaces }),
      layer({
        above: true,
        class: 'topos-writing-rewrite-actions',
        update: redraw,
        markers: actions,
        // unlike the surfaces, these are for everyone
        mount: (dom) => dom.removeAttribute('aria-hidden'),
      }),
    ],
  }
}
