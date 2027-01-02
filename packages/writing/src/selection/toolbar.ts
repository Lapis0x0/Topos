import { ViewPlugin, type EditorView, type PluginValue, type ViewUpdate } from '@codemirror/view'
import type { Extension } from '@codemirror/state'
import type { Context } from '@topos/cordis'
import { createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { readConfig } from '../config.ts'
import { openLayer } from '../layer.ts'
import { usableActions, type ResolvedAction } from './actions.ts'
import { endOf, pick, type Picked } from './picked.ts'
import { Toolbar } from './Toolbar.tsx'

/** Selecting says so at every character; the button waits for where it ends up. */
const SETTLES = 150

export interface SelectionHandlers {
  act(action: ResolvedAction, picked: Picked): void
  adjustLength(picked: Picked, drag: { from: number; to: number }): void
}

/** The button that comes up at the end of a selection (see `Toolbar`). */
export function selectionToolbar(ctx: Context, handlers: SelectionHandlers): Extension {
  return ViewPlugin.define((view) => new SelectionToolbar(ctx, handlers, view))
}

class SelectionToolbar implements PluginValue {
  private timer?: ReturnType<typeof setTimeout>
  private shown?: { picked: Picked; layer: ReturnType<typeof openLayer>; root: Root }
  private readonly doc: Document
  private frame = 0

  constructor(
    private readonly ctx: Context,
    private readonly handlers: SelectionHandlers,
    private readonly view: EditorView,
  ) {
    this.doc = view.dom.ownerDocument
    this.doc.addEventListener('selectionchange', this.changed)
    this.doc.addEventListener('pointerdown', this.pressed, true)
    this.doc.addEventListener('keydown', this.key, true)
    // of anything the editor is in: a pane, a board
    this.doc.addEventListener('scroll', this.moved, { capture: true, passive: true })
    this.doc.defaultView?.addEventListener('resize', this.moved)
  }

  update(update: ViewUpdate): void {
    if (update.docChanged) this.hide()
    if (this.shown && update.geometryChanged) this.moved()
  }

  destroy(): void {
    clearTimeout(this.timer)
    this.doc.removeEventListener('selectionchange', this.changed)
    this.doc.removeEventListener('pointerdown', this.pressed, true)
    this.doc.removeEventListener('keydown', this.key, true)
    this.doc.removeEventListener('scroll', this.moved, true)
    this.doc.defaultView?.removeEventListener('resize', this.moved)
    this.hide()
  }

  private readonly changed = () => {
    const selection = this.doc.getSelection()
    const inside = !!selection?.anchorNode && this.view.contentDOM.contains(selection.anchorNode)
    if (!inside && !this.shown) return
    clearTimeout(this.timer)
    this.timer = setTimeout(() => this.settle(), SETTLES)
  }

  private readonly pressed = (event: PointerEvent) => {
    if (!this.shown?.layer.element.contains(event.target as Node)) this.hide()
  }

  private readonly key = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || !this.shown) return
    event.preventDefault()
    event.stopPropagation()
    this.hide()
  }

  private readonly moved = () => {
    if (!this.shown || this.frame) return
    this.frame = requestAnimationFrame(() => {
      this.frame = 0
      this.render()
    })
  }

  private settle(): void {
    const selection = this.doc.getSelection()
    const inside = !!selection?.anchorNode && !selection.isCollapsed && this.view.contentDOM.contains(selection.anchorNode)
    const picked = inside && readConfig(this.ctx).selectionEnabled ? pick(this.view) : null
    if (!picked) return this.hide()
    const before = this.shown?.picked
    if (before && before.from === picked.from && before.to === picked.to && before.content === picked.content) return
    this.hide()
    const layer = openLayer(this.view, 'selection')
    this.shown = { picked, layer, root: createRoot(layer.element) }
    this.render()
  }

  private hide(): void {
    const shown = this.shown
    if (!shown) return
    this.shown = undefined
    shown.layer.close()
    // not while React may be in the middle of the click that led here
    setTimeout(() => shown.root.unmount())
  }

  private render(): void {
    const shown = this.shown
    if (!shown) return
    const { picked, layer, root } = shown
    const end = endOf(picked)
    layer.element.hidden = !end
    if (!end) return
    const content = this.view.contentDOM.getBoundingClientRect()
    const { left, right, top, bottom } = this.view.scrollDOM.getBoundingClientRect()
    root.render(
      createElement(Toolbar, {
        end,
        bounds: { left, top, right: Math.min(right, innerWidth), bottom: Math.min(bottom, innerHeight) },
        center: (content.left + content.right) / 2,
        actions: usableActions(this.ctx, !picked.editable),
        label: this.ctx.i18n.t('writing.selection'),
        onAction: (action) => {
          this.hide()
          this.handlers.act(action, picked)
        },
        onLengthDrag: picked.editable
          ? {
              label: this.ctx.i18n.t('writing.length.handle'),
              start: (from, to) => {
                this.hide()
                this.handlers.adjustLength(picked, { from, to })
              },
            }
          : undefined,
      }),
    )
  }
}
