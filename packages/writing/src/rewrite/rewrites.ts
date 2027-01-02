import type { ChangeDesc, Extension } from '@codemirror/state'
import { EditorView, ViewPlugin } from '@codemirror/view'
import type { Context } from '@topos/cordis'
import { readConfig } from '../config.ts'
import { titleOf } from '../editors.ts'
import type { Models, ModelSlot } from '@topos/models/client'
import { modelsFor, tellFailure } from '../notices.ts'
import type { Picked } from '../selection/picked.ts'
import { drawCandidate } from './candidate.ts'
import { lengthPrompt, rewritePrompt, unfenced } from './prompt.ts'
import { heightOf, type Rect } from './surface.ts'
import { columnOf, linesOf, ownChange, rewriteView, setRewrites, surfaceOf, type Phase, type RewriteVisual } from './view.ts'

/** Less than this part of a line is not a change of length. */
const LEAST_DRAG = 0.15
/** How long the room left over takes to close. */
const SETTLE_MS = 240

interface Rewrite {
  id: string
  view: EditorView
  from: number
  to: number
  original: string
  kind: 'instruction' | 'length'
  /** For a length: what the model is told about the passage. */
  passage?: { title: string; before: string; after: string }
  instruction?: string
  phase: Phase
  /** The new text, once it is all there: shown in place of the original until it is accepted or rejected. */
  result: string | null
  /** The person is looking at the original again. */
  originalShown: boolean
  received: string
  /** How much of `received` is on screen. */
  revealed: number
  request: AbortController
  /** How much text the original is, in full lines. */
  capacity: number
  target: { height: number; capacity: number }
  reserve: number
  /** The room kept when the model started writing. */
  kept: number
  held: Rect[] | null
  overflow: number
  drag: { y: number; height: number; capacity: number; phase: Phase } | null
  /** One frame at a time for each of these. */
  frames: Map<string, number>
  follow: boolean
}

/**
 * Rewrites of a selection, where it stands: the new text comes in over the
 * old and then takes its place on screen, and only accepting it changes the
 * note. So nothing of it is ever saved, undone or seen by another editor
 * before that.
 */
export class Rewrites {
  private readonly all = new Map<string, Rewrite>()
  private readonly drawn: ReturnType<typeof rewriteView>

  constructor(private readonly ctx: Context) {
    const t = (key: string, params?: Record<string, string>) => ctx.i18n.t(`writing.${key}`, params)
    this.drawn = rewriteView({
      draw: (dom, view, text, whole) => drawCandidate(ctx, dom, view, text, whole),
      words: {
        stop: () => t('stop'),
        accept: () => t('rewrite.accept'),
        reject: () => t('rewrite.reject'),
        original: () => t('rewrite.original'),
        handle: () => t('length.handle'),
        length: (ratio) => {
          const way = ratio < 0.95 ? 'condense' : ratio <= 1.05 ? 'adjust' : ratio <= 2.5 ? 'expand' : 'freeExpand'
          return `${t(`length.${way}`)} · ×${ratio.toFixed(1)}`
        },
      },
      stop: (id) => this.all.get(id)?.request.abort(),
      accept: (id) => this.accept(id),
      reject: (id) => this.remove(this.all.get(id)),
      toggleOriginal: (id) => {
        const rewrite = this.all.get(id)
        if (!rewrite) return
        rewrite.originalShown = !rewrite.originalShown
        this.draw(rewrite.view)
      },
      showsOriginal: (id) => this.all.get(id)?.originalShown ?? false,
      drag: {
        start: (id, y) => this.dragStart(this.all.get(id), y),
        move: (id, y) => this.dragMove(this.all.get(id), y),
        finish: (id, y) => this.dragFinish(this.all.get(id), y),
        cancel: (id) => this.dragCancel(this.all.get(id)),
      },
    })
  }

  /** Rewrite what was picked as `instruction` says. */
  rewrite(picked: Picked, instruction: string): void {
    const models = modelsFor(this.ctx, 'writing')
    if (!models || !this.stillThere(picked)) return
    const rewrite = this.add(picked, { kind: 'instruction', instruction, phase: 'waiting' })
    rewrite.held = linesOf(rewrite.view, this.visual(rewrite))
    this.draw(rewrite.view)
    void this.run(rewrite, models, 'writing')
  }

  /** Adjust the length of what was picked, going on with a drag that started elsewhere. */
  adjustLength(picked: Picked, drag: { from: number; to: number }): void {
    if (!modelsFor(this.ctx, 'completion') || !this.stillThere(picked)) return
    const { view, from, to } = picked
    const { doc } = view.state
    const config = readConfig(this.ctx)
    const rewrite = this.add(picked, {
      kind: 'length',
      phase: 'resizing',
      passage: {
        title: titleOf(view),
        before: doc.sliceString(Math.max(0, from - config.quickAskContextBefore), from),
        after: doc.sliceString(to, to + config.quickAskContextAfter),
      },
    })
    this.dragStart(rewrite, drag.from)
    this.applyDrag(rewrite, drag.to)
    const { signal } = this.untilDropped(rewrite)
    const listen = { capture: true, signal }
    const document = view.dom.ownerDocument
    document.addEventListener('pointermove', (event) => this.dragMove(rewrite, event.clientY), listen)
    for (const type of ['pointerup', 'pointercancel'] as const)
      document.addEventListener(
        type,
        (event) => {
          this.dropped(rewrite)
          if (type === 'pointerup') this.dragFinish(rewrite, event.clientY)
          else this.dragCancel(rewrite)
        },
        listen,
      )
  }

  /** Stop whatever is being written in `view`. Returns whether anything was. */
  stop(view: EditorView): boolean {
    const busy = [...this.all.values()].filter(
      (rewrite) => rewrite.view === view && ['resizing', 'waiting', 'streaming'].includes(rewrite.phase),
    )
    for (const rewrite of busy) {
      if (rewrite.phase === 'resizing') this.dragCancel(rewrite)
      else rewrite.request.abort()
    }
    return busy.length > 0
  }

  extension(): Extension {
    return [
      this.drawn.extension,
      EditorView.updateListener.of((update) => {
        if (!update.docChanged) return
        const own = update.transactions.find((transaction) => transaction.annotation(ownChange))?.annotation(ownChange)
        for (const rewrite of [...this.all.values()])
          if (rewrite.view === update.view && rewrite.id !== own) this.moved(rewrite, update.changes)
      }),
      EditorView.domEventHandlers({
        keydown: (event, view) => event.key === 'Escape' && !event.isComposing && this.stop(view),
        wheel: (_, view) => this.stay(view),
        touchstart: (_, view) => this.stay(view),
        pointerdown: (_, view) => this.stay(view),
        beforeinput: (_, view) => this.stay(view),
      }),
      ViewPlugin.define((view) => ({
        destroy: () => {
          for (const rewrite of this.all.values()) if (rewrite.view === view) this.forget(rewrite)
        },
      })),
    ]
  }

  private readonly drops = new Map<Rewrite, AbortController>()

  private untilDropped(rewrite: Rewrite): AbortController {
    const until = new AbortController()
    this.drops.set(rewrite, until)
    return until
  }

  private dropped(rewrite: Rewrite): void {
    this.drops.get(rewrite)?.abort()
    this.drops.delete(rewrite)
  }

  private add(picked: Picked, options: Pick<Rewrite, 'kind' | 'phase'> & Partial<Rewrite>): Rewrite {
    const { view, from, to } = picked
    for (const other of this.all.values()) if (other.view === view && other.from < to && other.to > from) this.remove(other)
    const rewrite: Rewrite = {
      id: crypto.randomUUID(),
      view,
      from,
      to,
      original: view.state.sliceDoc(from, to),
      result: null,
      originalShown: false,
      received: '',
      revealed: 0,
      request: new AbortController(),
      capacity: 1,
      target: { height: 0, capacity: 1 },
      reserve: 0,
      kept: 0,
      held: null,
      overflow: 0,
      drag: null,
      frames: new Map(),
      follow: true,
      ...options,
    }
    this.measure(rewrite)
    rewrite.capacity = rewrite.target.capacity
    this.all.set(rewrite.id, rewrite)
    view.dispatch({ selection: { anchor: from }, effects: this.effect(view) })
    view.focus()
    return rewrite
  }

  private stillThere({ view, from, to, content, editable }: Picked): boolean {
    const there = editable && !view.state.readOnly && view.dom.isConnected && view.state.sliceDoc(from, to) === content
    if (!there) this.ctx.notifications.show({ message: this.ctx.i18n.t('writing.rewrite.expired') })
    return there
  }

  private accept(id: string): void {
    const rewrite = this.all.get(id)
    if (rewrite?.phase !== 'review' || rewrite.result === null) return
    const { view, from, to } = rewrite
    this.forget(rewrite)
    const insert = view.state.toText(rewrite.result)
    view.dispatch({
      changes: { from, to, insert },
      selection: { anchor: from + insert.length },
      effects: this.effect(view),
      annotations: ownChange.of(id),
      userEvent: 'input.rewrite',
    })
    view.focus()
  }

  private async run(rewrite: Rewrite, models: Models, slot: ModelSlot): Promise<void> {
    const { request } = rewrite
    const before = rewrite.result
    const prompt =
      rewrite.kind === 'length'
        ? lengthPrompt({ ...rewrite.passage!, selected: rewrite.original }, rewrite.target.capacity / rewrite.capacity)
        : rewritePrompt(rewrite.instruction!, rewrite.original)
    try {
      const reasoning = slot === 'completion' ? readConfig(this.ctx).completionReasoning : undefined
      for await (const text of models.stream({ model: slot, ...prompt, reasoning, signal: request.signal })) {
        if (request.signal.aborted) break
        rewrite.received += text
        this.reveal(rewrite, text.length)
      }
    } catch (error) {
      if (!request.signal.aborted) tellFailure(this.ctx, error)
    }
    if (this.all.get(rewrite.id) !== rewrite || rewrite.request !== request) return
    this.cancelFrame(rewrite, 'reveal')
    const text = unfenced(rewrite.received, rewrite.original).trim()
    // what came before it stopped is still worth a look
    rewrite.result = text || before
    if (rewrite.result === null) return this.remove(rewrite)
    await this.settle(rewrite)
  }

  /** Let the text in at the pace it comes, a little in each frame. */
  private reveal(rewrite: Rewrite, arrived: number): void {
    const step = arrived <= 24 ? arrived : Math.max(2, Math.ceil(arrived / 60))
    const go = () => {
      if (rewrite.revealed >= rewrite.received.length) return
      // a page out of sight gets no frames to speak of
      const all = rewrite.view.dom.ownerDocument.hidden
      rewrite.revealed = all ? rewrite.received.length : Math.min(rewrite.received.length, rewrite.revealed + step)
      rewrite.phase = 'streaming'
      this.draw(rewrite.view)
      this.frame(rewrite, 'fit', () => this.fit(rewrite))
      if (!all) this.frame(rewrite, 'reveal', go)
    }
    if (!rewrite.frames.has('reveal')) this.frame(rewrite, 'reveal', go)
  }

  /** Keep the surface as large as the text in it, and the end of it in sight. */
  private fit(rewrite: Rewrite): void {
    if (rewrite.phase !== 'streaming') return
    const { view } = rewrite
    const overflow = Math.max(rewrite.overflow, heightOf(linesOf(view, this.visual(rewrite))) - rewrite.target.height)
    if (Math.abs(overflow - rewrite.overflow) >= 0.5) {
      rewrite.overflow = overflow
      rewrite.reserve = rewrite.kept + overflow
      this.draw(view)
    }
    if (!rewrite.follow) return
    const end = view.dom.querySelector(`[data-rewrite-incoming="${rewrite.id}"]`)?.getBoundingClientRect().bottom
    const { bottom } = view.scrollDOM.getBoundingClientRect()
    if (end !== undefined && end > bottom - 48) view.scrollDOM.scrollBy({ top: Math.min(end - bottom + 64, 120) / view.scaleY })
  }

  /** Put the new text in place of the old, and let the room left over close. */
  private async settle(rewrite: Rewrite): Promise<void> {
    const { view } = rewrite
    this.cancelFrame(rewrite, 'fit')
    rewrite.phase = 'settling'
    rewrite.overflow = 0
    this.draw(view)
    rewrite.reserve = Math.max(0, rewrite.target.height - heightOf(linesOf(view, this.visual(rewrite))))
    const from = rewrite.reserve
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches || view.dom.ownerDocument.hidden
    if (from > 0.5 && !still) {
      const started = performance.now()
      await new Promise<void>((done) => {
        const step = () => {
          const progress = Math.min(1, (performance.now() - started) / SETTLE_MS)
          rewrite.reserve = from * (1 - progress) ** 3
          this.draw(view)
          if (progress < 1 && this.all.has(rewrite.id)) this.frame(rewrite, 'settle', step)
          else done()
        }
        step()
      })
    }
    if (!this.all.has(rewrite.id)) return
    rewrite.phase = 'review'
    rewrite.reserve = 0
    rewrite.held = null
    this.draw(view)
    this.measure(rewrite)
    this.draw(view)
  }

  /** Take the height and length of what is shown now as the target. */
  private measure(rewrite: Rewrite): void {
    const { view } = rewrite
    const line = view.defaultLineHeight * view.scaleY
    const lines = linesOf(view, this.visual(rewrite))
    const column = columnOf(view)
    const width = Math.max(1, column.right - column.left)
    const capacity = lines.reduce(
      (sum, rect) => sum + (Math.min(width, rect.width) / width) * Math.max(1, Math.round(rect.height / line)),
      0,
    )
    rewrite.target = { height: Math.max(line, heightOf(lines)), capacity: Math.max(0.01, capacity) }
  }

  private dragStart(rewrite: Rewrite | undefined, y: number): void {
    if (!rewrite || (rewrite.phase !== 'resizing' && rewrite.phase !== 'review')) return
    rewrite.originalShown = false
    const { phase, target } = rewrite
    rewrite.drag = { y, ...target, phase }
    rewrite.phase = 'resizing'
    this.draw(rewrite.view)
  }

  private dragMove(rewrite: Rewrite | undefined, y: number): void {
    if (rewrite?.drag) this.frame(rewrite, 'drag', () => this.applyDrag(rewrite, y))
  }

  private applyDrag(rewrite: Rewrite, y: number): void {
    const { drag, view } = rewrite
    if (!drag) return
    const line = view.defaultLineHeight * view.scaleY
    const height = Math.max(line, drag.height + y - drag.y)
    rewrite.target = { height, capacity: Math.max(Math.min(rewrite.capacity, 0.1), drag.capacity + (height - drag.height) / line) }
    rewrite.reserve = Math.max(0, height - heightOf(linesOf(view, this.visual(rewrite))))
    this.draw(view)
  }

  private dragFinish(rewrite: Rewrite | undefined, y: number): void {
    if (!rewrite?.drag) return
    this.cancelFrame(rewrite, 'drag')
    this.applyDrag(rewrite, y)
    const { view, drag } = rewrite
    if (Math.abs(rewrite.target.height - drag.height) < view.defaultLineHeight * view.scaleY * LEAST_DRAG) return this.dragCancel(rewrite)
    const models = modelsFor(this.ctx, 'completion')
    if (!models) return this.dragCancel(rewrite)
    rewrite.drag = null
    rewrite.held = surfaceOf(view, rewrite, linesOf(view, this.visual(rewrite)), rewrite.reserve)
    rewrite.kept = rewrite.reserve
    rewrite.overflow = 0
    rewrite.received = ''
    rewrite.revealed = 0
    rewrite.phase = 'waiting'
    rewrite.request = new AbortController()
    this.draw(view)
    void this.run(rewrite, models, 'completion')
  }

  private dragCancel(rewrite: Rewrite | undefined): void {
    if (!rewrite?.drag) return
    this.dropped(rewrite)
    this.cancelFrame(rewrite, 'drag')
    const { height, capacity, phase } = rewrite.drag
    rewrite.drag = null
    // dragged straight from a selection and let go where it was: nothing was asked for
    if (phase === 'resizing') return this.remove(rewrite)
    rewrite.target = { height, capacity }
    rewrite.reserve = 0
    rewrite.phase = phase
    this.draw(rewrite.view)
  }

  /** The note changed around a rewrite, or under it: then there is nothing left to put it in place of. */
  private moved(rewrite: Rewrite, changes: ChangeDesc): void {
    let under = false
    changes.iterChangedRanges((from, to) => {
      if (from < rewrite.to && to > rewrite.from) under = true
    })
    rewrite.from = changes.mapPos(rewrite.from, 1)
    rewrite.to = Math.max(rewrite.from, changes.mapPos(rewrite.to, -1))
    if (!under) return
    this.remove(rewrite)
    this.ctx.notifications.show({ message: this.ctx.i18n.t('writing.rewrite.expired') })
  }

  private remove(rewrite: Rewrite | undefined): void {
    if (!rewrite || !this.all.has(rewrite.id)) return
    this.forget(rewrite)
    this.draw(rewrite.view)
  }

  private forget(rewrite: Rewrite): void {
    this.all.delete(rewrite.id)
    this.dropped(rewrite)
    rewrite.request.abort()
    for (const name of [...rewrite.frames.keys()]) this.cancelFrame(rewrite, name)
  }

  private stay(view: EditorView): false {
    for (const rewrite of this.all.values()) if (rewrite.view === view) rewrite.follow = false
    return false
  }

  private frame(rewrite: Rewrite, name: string, run: () => void): void {
    this.cancelFrame(rewrite, name)
    rewrite.frames.set(
      name,
      requestAnimationFrame(() => {
        rewrite.frames.delete(name)
        if (this.all.has(rewrite.id)) run()
      }),
    )
  }

  private cancelFrame(rewrite: Rewrite, name: string): void {
    const frame = rewrite.frames.get(name)
    if (frame !== undefined) cancelAnimationFrame(frame)
    rewrite.frames.delete(name)
  }

  private draw(view: EditorView): void {
    view.dispatch({ effects: this.effect(view) })
  }

  private effect(view: EditorView) {
    return setRewrites.of([...this.all.values()].filter((rewrite) => rewrite.view === view).map((rewrite) => this.visual(rewrite)))
  }

  private visual(rewrite: Rewrite): RewriteVisual {
    const { id, from, to, phase, kind, result, target, capacity, reserve, held, overflow } = rewrite
    return {
      id,
      from,
      to,
      phase,
      kind,
      shown: rewrite.originalShown ? null : result,
      incoming: unfenced(rewrite.received.slice(0, rewrite.revealed), rewrite.original).trimStart(),
      targetHeight: target.height,
      ratio: target.capacity / capacity,
      reserve,
      scale: rewrite.view.scaleY,
      held,
      overflow,
    }
  }
}
