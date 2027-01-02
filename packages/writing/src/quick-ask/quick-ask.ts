import type { Extension } from '@codemirror/state'
import { type EditorView, ViewPlugin } from '@codemirror/view'
import type { EmbeddedConversation } from '@topos/agent/client'
import type { Context } from '@topos/cordis'
import { OPEN_MODEL_SETTINGS } from '@topos/models/client'
import { createElement, type PointerEvent as ReactPointerEvent } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { Suggestions } from '../completion/suggestions.ts'
import { readConfig, updateConfig } from '../config.ts'
import { pathOf, titleOf } from '../editors.ts'
import { openLayer } from '../layer.ts'
import type { Rewrites } from '../rewrite/rewrites.ts'
import { columnOf } from '../rewrite/view.ts'
import { endOf, pick, type Picked } from '../selection/picked.ts'
import { askedField, setAsked } from './asked.ts'
import { continueWriting } from './continue.ts'
import { Panel, type Mode, type PanelHost, type WriteMode } from './Panel.tsx'
import { askContext } from './prompt.ts'
import { quickAskTrigger } from './trigger.ts'

const MARGIN = 12
const WIDTH = 420
const LEAST = { width: 300, height: 120 }

export interface OpenOptions {
  /** What it is about; else the selection there is, if any. */
  picked?: Picked
  mode?: Mode
  /** Asked at once. */
  prompt?: string
}

interface Open {
  view: EditorView
  layer: ReturnType<typeof openLayer>
  root: Root
  frame: HTMLElement
  /** The person has put it somewhere: it stays there. */
  moved: boolean
  conversation?: EmbeddedConversation
  /** The selection it was opened on. */
  range?: { from: number; to: number }
  dispose(): void
}

/** The small window a question is asked in, next to the caret (see `Panel`). There is one at a time. */
export class QuickAsk {
  private open?: Open
  /** One that the agent can be had from, while it is there. */
  private withAgent?: Context

  constructor(
    private readonly ctx: Context,
    private readonly suggestions: Suggestions,
    private readonly rewrites: Rewrites,
  ) {
    ctx.inject(['agent'], (inner) => {
      inner.effect(() => {
        this.withAgent = inner
        return () => {
          this.withAgent = undefined
          if (this.open?.conversation) this.close()
        }
      }, 'writing.quickAsk.agent')
    })
  }

  extension(): Extension {
    return [
      askedField,
      quickAskTrigger(this.ctx, (view) => this.show(view)),
      // the window goes with the editor it was opened in
      ViewPlugin.define((view) => ({
        destroy: () => {
          if (this.open?.view === view) this.close({ gone: true })
        },
      })),
    ]
  }

  show(view: EditorView, { picked = pick(view) ?? undefined, mode, prompt }: OpenOptions = {}): void {
    this.close({ focus: false })
    this.suggestions.dismiss()
    const { ctx } = this
    const config = readConfig(ctx)
    const at = picked?.to ?? view.state.selection.main.head
    const first = picked ? endOf(picked) : view.coordsAtPos(at)
    // what is picked in a table or a rendered block is known by the browser's selection, which the window's field takes
    const anchor = () =>
      picked && picked.to === picked.from ? first : view.coordsAtPos(Math.min(at, view.state.doc.length), picked ? -1 : 1)
    const readOnly = view.state.readOnly || (picked !== undefined && !picked.editable)
    const { withAgent } = this
    const writeModes: WriteMode[] = readOnly ? [] : mode === 'rewrite' ? ['rewrite', 'continue'] : ['continue']
    const modes: Mode[] = [...(withAgent ? (['ask', 'agent', 'agent-yolo'] as const) : []), ...writeModes]
    if (modes.length === 0) return

    const layer = openLayer(view, 'quick-ask', () => this.follow(open, anchor()))
    const frame = layer.element.appendChild(document.createElement('div'))
    frame.className = 'topos-writing-panel-frame'
    const open: Open = { view, layer, root: createRoot(frame), frame, moved: false, dispose: this.listen(view) }
    this.open = open
    // the mark stands for the selection, which the caret leaves so that an answer goes after it
    const range = picked && picked.to > picked.from ? { from: picked.from, to: picked.to } : undefined
    const mark = (busy: boolean) => range && view.dispatch({ effects: setAsked.of({ ...range, busy }) })
    if (range) view.dispatch({ selection: { anchor: range.to }, effects: setAsked.of({ ...range, busy: false }) })
    open.range = range

    const conversation = withAgent?.agent.embed()
    open.conversation = conversation
    if (conversation) {
      const unfollow = conversation.state.subscribe(() => mark(conversation.state.getSnapshot().running))
      const unlisten = open.dispose
      open.dispose = () => {
        unlisten()
        unfollow()
        conversation.dispose()
      }
    }
    const remembered = modes.includes(config.quickAskMode) ? config.quickAskMode : modes[0]!
    const host: PanelHost = {
      ctx,
      selection: picked && { text: picked.content.replace(/\s+/g, ' ').slice(0, 80), lines: linesText(ctx, picked) },
      writeModes,
      mode: mode && modes.includes(mode) ? mode : remembered,
      setMode: (next) => void (next !== 'rewrite' && updateConfig(ctx, { quickAskMode: next })),
      prompt,
      agent: conversation && { ctx: withAgent!, conversation },
      context: (withSelection) => {
        const about = withSelection ? picked : undefined
        return { selection: about && reference(about), context: this.contextOf(view, about) }
      },
      asked: () => {
        if (config.quickAskAutoDock && !open.moved) this.dock(open)
      },
      write: (next, instruction) => {
        this.close()
        if (next === 'continue') void continueWriting(ctx, this.suggestions, view, instruction)
        else if (picked) this.rewrites.rewrite(picked, instruction)
      },
      insert: view.state.readOnly ? undefined : (text) => this.insert(view, text),
      openInChat: () => {
        conversation?.openInChat()
        this.close({ focus: false })
      },
      openModels: () => {
        this.close({ focus: false })
        ctx.actions.run(OPEN_MODEL_SETTINGS)
      },
      close: () => this.close(),
      move: {
        start: (event) => this.drag(open, event),
        resize: (edge, event) => this.resize(open, edge, event),
      },
    }
    this.place(open, first)
    open.root.render(createElement(Panel, { host }))
    // its height is known once it is drawn: then it may have to go above
    requestAnimationFrame(() => this.open === open && this.follow(open, anchor()))
  }

  /** Close it, and go back to the text. What was being answered stops. */
  close({ focus = true, gone = false } = {}): void {
    const { open } = this
    if (!open) return
    this.open = undefined
    open.dispose()
    const { view, range } = open
    // before the field that has it goes: a card of a whiteboard whose editor loses the focus is closed
    if (!gone && (focus || open.layer.element.contains(view.dom.ownerDocument.activeElement))) view.focus()
    open.layer.close()
    setTimeout(() => open.root.unmount())
    if (gone) return
    if (range) {
      // closed with nothing done: the selection is there again
      const { doc, selection } = view.state
      const back = selection.main.empty && selection.main.head === range.to && range.to <= doc.length
      view.dispatch({ effects: setAsked.of(null), selection: back ? { anchor: range.from, head: range.to } : undefined })
    }
  }

  private listen(view: EditorView): () => void {
    const window = view.dom.ownerDocument.defaultView!
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing || !this.open) return
      // a menu or a question of the agent's is open in it, which the key closes
      if (this.open.layer.element.querySelector('[role="menu"], [role="listbox"], dialog[open]')) return
      event.preventDefault()
      event.stopPropagation()
      // the first Escape only stops an answer; the next one closes
      const { conversation } = this.open
      if (conversation?.state.getSnapshot().running) conversation.stop()
      else this.close()
    }
    const onResize = () => this.open && this.keepInside(this.open)
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('resize', onResize)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('resize', onResize)
    }
  }

  private contextOf(view: EditorView, picked: Picked | undefined): string {
    const { quickAskContextBefore, quickAskContextAfter } = readConfig(this.ctx)
    const { doc, selection } = view.state
    const from = picked ? Math.min(picked.from, doc.length) : selection.main.head
    const to = picked ? Math.min(picked.to, doc.length) : from
    return askContext({
      title: titleOf(view),
      path: pathOf(view),
      before: doc.sliceString(Math.max(0, from - quickAskContextBefore), from),
      after: doc.sliceString(to, to + quickAskContextAfter),
      selected: picked !== undefined,
    })
  }

  private insert(view: EditorView, text: string): void {
    const { head } = view.state.selection.main
    // after what the question was about, as text of its own
    const insert = view.state.toText(this.open?.range?.to === head ? `\n\n${text}` : text)
    this.close()
    view.dispatch({
      changes: { from: head, insert },
      selection: { anchor: head + insert.length },
      scrollIntoView: true,
      userEvent: 'input.paste',
    })
  }

  /** The text is elsewhere on screen: stay with it, unless the person put the window where it is. */
  private follow(open: Open, anchor: { top: number; bottom: number } | null): void {
    if (open.moved) this.keepInside(open)
    else if (open.frame.dataset.docked !== undefined) this.dock(open)
    else if (anchor) this.place(open, anchor)
  }

  /** Under the line of `anchor`, or above it when there is no room, at the start of the text column. */
  private place({ view, frame }: Open, anchor: { top: number; bottom: number } | null): void {
    const shown = view.scrollDOM.getBoundingClientRect()
    const { top, bottom } = anchor ?? { top: shown.top, bottom: shown.top }
    const height = frame.offsetHeight
    const column = columnOf(view)
    const width = Math.min(WIDTH, innerWidth - 2 * MARGIN)
    const below = bottom + 6
    const above = top - 6 - height
    const fits = below + height <= innerHeight - MARGIN
    Object.assign(frame.style, {
      width: `${width}px`,
      left: `${Math.max(MARGIN, Math.min(column.left, innerWidth - MARGIN - width))}px`,
      top: `${Math.round(fits || above < MARGIN ? Math.max(MARGIN, Math.min(below, innerHeight - MARGIN - height)) : above)}px`,
    })
  }

  /** Out of the way of the text: the top right corner of the page. */
  private dock({ view, frame }: Open): void {
    const page = (view.dom.closest('.topos-pane') ?? view.scrollDOM).getBoundingClientRect()
    frame.dataset.docked = ''
    frame.style.left = `${Math.max(MARGIN, page.right - MARGIN - frame.offsetWidth)}px`
    frame.style.top = `${Math.max(MARGIN, view.scrollDOM.getBoundingClientRect().top + MARGIN)}px`
  }

  private keepInside({ frame }: Open): void {
    frame.style.left = `${Math.max(MARGIN, Math.min(frame.offsetLeft, innerWidth - MARGIN - frame.offsetWidth))}px`
    frame.style.top = `${Math.max(MARGIN, Math.min(frame.offsetTop, innerHeight - MARGIN - frame.offsetHeight))}px`
  }

  private drag(open: Open, event: ReactPointerEvent): void {
    const { frame } = open
    const from = { x: event.clientX - frame.offsetLeft, y: event.clientY - frame.offsetTop }
    follow(event, (to) => {
      open.moved = true
      delete frame.dataset.docked
      frame.style.left = `${to.clientX - from.x}px`
      frame.style.top = `${to.clientY - from.y}px`
      this.keepInside(open)
    })
  }

  private resize({ frame }: Open, edge: 'right' | 'bottom' | 'corner', event: ReactPointerEvent): void {
    const { offsetWidth, offsetHeight } = frame
    follow(event, (to) => {
      if (edge !== 'bottom') frame.style.width = `${Math.max(LEAST.width, offsetWidth + to.clientX - event.clientX)}px`
      if (edge !== 'right') {
        frame.dataset.sized = ''
        frame.style.height = `${Math.max(LEAST.height, offsetHeight + to.clientY - event.clientY)}px`
      }
    })
  }
}

/** Call `move` for a drag that `event` started, until it ends. */
function follow(event: ReactPointerEvent, move: (event: PointerEvent) => void): void {
  event.preventDefault()
  const handle = event.currentTarget as HTMLElement
  handle.setPointerCapture(event.pointerId)
  const end = () => {
    handle.removeEventListener('pointermove', move)
    handle.removeEventListener('pointerup', end)
    handle.removeEventListener('pointercancel', end)
  }
  handle.addEventListener('pointermove', move)
  handle.addEventListener('pointerup', end)
  handle.addEventListener('pointercancel', end)
}

function linesText(ctx: Context, { startLine, endLine }: Picked): string {
  return startLine === endLine
    ? ctx.i18n.t('writing.about.line', { line: startLine })
    : ctx.i18n.t('writing.about.lines', { from: startLine, to: endLine })
}

/** What was picked, as the chat refers to it. */
export const reference = ({ path, content, startLine, endLine }: Picked) => ({ path, content, startLine, endLine })
