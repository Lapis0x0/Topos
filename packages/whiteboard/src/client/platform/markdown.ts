import { EditorView } from '@codemirror/view'
import type { Context } from '@topos/cordis'
import { createTextEditor, mountRendered } from '@topos/markdown/client'
import type { CardContentView, CardContentViewOptions, CardEditor, CardEditorOptions, MarkdownRenderer } from '../../platform/types.ts'

/** What a card's rendering is laid out on: the lines of an editor showing the same text. */
const LAYOUT = { sections: true, breaks: true } as const

/** Render into `container`, with what the text embeds told it is inside the board. */
function mount(ctx: Context, container: HTMLElement, text: string, sourcePath: string, board: () => string | undefined): () => void {
  const around = board()
  return mountRendered(ctx, container, text, { sourcePath, embedChain: around === undefined ? [] : [around] }, LAYOUT)
}

export function createRenderer(ctx: Context, board: () => string | undefined): MarkdownRenderer {
  let clean: (() => void) | undefined
  let unloaded = false
  return {
    render: async (markdown, container, sourcePath) => {
      if (unloaded) throw new Error('the renderer was unloaded')
      clean?.()
      clean = mount(ctx, container, markdown, sourcePath, board)
    },
    unload: () => {
      unloaded = true
      clean?.()
      clean = undefined
    },
  }
}

/** On the scrolling rendering of a whole note: the browser leaves out what is far from sight (styles/cards/content.css). */
const WHOLE_CLASS = 'topos-whiteboard-card-whole'

/**
 * A whole note, rendered as every other card is and scrolled by its own
 * element. Its sections far from sight are not laid out or painted
 * (`content-visibility`), so a long note costs its HTML and little else.
 */
export function createContentView(ctx: Context, options: CardContentViewOptions, board: () => string | undefined): CardContentView {
  const { container, sourcePath } = options
  const doc = container.ownerDocument
  const view = doc.createElement('div')
  view.className = `topos-whiteboard-card-view ${WHOLE_CLASS}`
  const sizer = doc.createElement('div')
  sizer.className = 'topos-whiteboard-card-sizer'
  view.append(sizer)
  container.append(view)

  let clean = () => {}
  let sections: { el: HTMLElement; line: number; end: number }[] = []
  const show = (text: string) => {
    clean()
    clean = mount(ctx, sizer, text, sourcePath, board)
    const last = text.split('\n').length
    const found = [...sizer.querySelectorAll<HTMLElement>(':scope > .om-section')]
    const starts = found.map((el) => Number(el.dataset.line))
    sections = found.map((el, i) => ({ el, line: starts[i]!, end: starts[i + 1] ?? last }))
  }
  show(options.value)

  /** The view's own pixels in one on screen: an ancestor may draw it scaled. */
  const scale = () => view.getBoundingClientRect().height / view.offsetHeight || 1
  const inset = () => Number.parseFloat(doc.defaultView!.getComputedStyle(view).paddingTop) || 0
  /** How far the section's start is above the top edge, in the view's own pixels. */
  const above = (el: HTMLElement) => (view.getBoundingClientRect().top - el.getBoundingClientRect().top) / scale() + inset()
  /** The section at the top edge. */
  const atTop = () => {
    let at = sections[0]
    for (const section of sections) {
      if (above(section.el) < -0.5) break
      at = section
    }
    return at
  }
  let gone = false
  /** Put the point `into(section)` of the section holding `line` at the top; again a frame later, once what is near has its real height. */
  const place = (line: number, into: (section: (typeof sections)[number]) => number, settled?: () => void) => {
    const section = sections.findLast((candidate) => candidate.line <= line) ?? sections[0]
    const go = () => {
      if (section) view.scrollTop -= above(section.el) - into(section)
    }
    go()
    doc.defaultView!.requestAnimationFrame(() => {
      if (!gone) go()
      settled?.()
    })
  }

  return {
    setValue: (text) => {
      const top = view.scrollTop
      show(text)
      view.scrollTop = top
    },
    getScrollLine: () => {
      const section = atTop()
      if (!section) return 0
      const height = section.el.offsetHeight
      const share = height > 0 ? Math.min(1, Math.max(0, above(section.el) / height)) : 0
      return section.line + share * (section.end - section.line)
    },
    getReadingPosition: () => {
      const section = atTop()
      return section && view.scrollTop > 0 ? { line: section.line, offset: Math.max(0, above(section.el)) } : { line: 0, offset: 0 }
    },
    scrollToLine: (line, settled) =>
      place(
        line,
        (section) => (Math.max(0, line - section.line) / Math.max(1, section.end - section.line)) * section.el.offsetHeight,
        settled,
      ),
    scrollTo: (line, offset, settled) => place(line, () => offset, settled),
    destroy: () => {
      gone = true
      clean()
      view.remove()
    },
  }
}

/** A card's editor (`CardEditor`), on the same editor notes are edited in. */
export function createCardEditor(ctx: Context, options: CardEditorOptions): CardEditor {
  const holder = options.container.ownerDocument.createElement('div')
  holder.className = 'topos-whiteboard-editor'
  options.container.append(holder)
  const { editor, dispose } = createTextEditor(ctx, {
    parent: holder,
    text: options.value,
    sourcePath: options.notePath ?? options.sourcePath,
    note: options.notePath !== undefined,
    onChange: options.onChange,
  })
  const { view } = editor
  let destroyed = false
  const onBlur = (event: FocusEvent) => {
    if (destroyed || !options.onBlur) return
    // into the editor's own search box or completion list: not left
    if (event.relatedTarget && view.dom.contains(event.relatedTarget as Node)) return
    options.onBlur(editor.getDoc())
  }
  view.dom.addEventListener('focusout', onBlur)

  const lineStart = (line: number) => {
    const { doc } = view.state
    return doc.line(Math.max(0, Math.min(Math.floor(line), doc.lines - 1)) + 1).from
  }
  /** Where the first text starts, from the top of the scroller, in screen pixels. */
  const inset = () => view.documentPadding.top * view.scaleY
  const edge = () => view.scrollDOM.getBoundingClientRect().top + inset() - view.documentTop
  /** Bring the block at `from` to the top edge, `above()` screen pixels past it, with the caret on `caretLine` or the first line below that is text. */
  const open = (caretLine: number, from: number, above: () => number) => {
    const { doc } = view.state
    let caret = doc.line(caretLine + 1).from
    for (let n = caretLine + 1; n <= doc.lines; n++) {
      const candidate = doc.line(n)
      const block = view.lineBlockAt(candidate.from)
      if (block.from === candidate.from && block.to === candidate.to) {
        caret = candidate.from
        break
      }
    }
    view.dispatch({
      selection: { anchor: caret },
      effects: EditorView.scrollIntoView(from, { y: 'start', yMargin: -above() }),
    })
    // CodeMirror scrolls in a frame it has just asked for; this one comes after it and before the paint
    view.dom.ownerDocument.defaultView!.requestAnimationFrame(() => {
      if (destroyed || !view.dom.isConnected) return
      const wanted = view.scrollDOM.getBoundingClientRect().top + inset() - above()
      const delta = view.documentTop + view.lineBlockAt(from).top - wanted
      if (Math.abs(delta) >= 1) view.scrollDOM.scrollTop += delta / view.scaleY
    })
  }

  return {
    getValue: () => editor.getDoc(),
    setValue: (text) => editor.setDoc(text),
    focus: () => editor.focus(),
    blur: () => view.contentDOM.blur(),
    hasFocus: () => view.hasFocus,
    getScrollLine: () => {
      const { doc } = view.state
      const at = edge()
      const block = view.lineBlockAtHeight(at)
      const first = doc.lineAt(block.from).number - 1
      const lines = doc.lineAt(block.to).number - first
      return first + lines * (block.height > 0 ? Math.min(1, Math.max(0, (at - block.top) / block.height)) : 0)
    },
    openAtLine: (line) => {
      const from = lineStart(line)
      open(view.state.doc.lineAt(from).number - 1, from, () => {
        const block = view.lineBlockAt(from)
        const { doc } = view.state
        const first = doc.lineAt(block.from).number - 1
        return ((line - first) / (doc.lineAt(block.to).number - first)) * block.height
      })
    },
    getScrollOffset: (line) => (edge() - view.lineBlockAt(lineStart(line)).top) / view.scaleY,
    openAt: (line, offset) => {
      const from = lineStart(line)
      const above = () => Math.max(0, offset) * view.scaleY
      const shown = view.lineBlockAtHeight(view.lineBlockAt(from).top + above())
      open(view.state.doc.lineAt(shown.from).number - 1, from, above)
    },
    destroy: () => {
      if (destroyed) return
      destroyed = true
      view.dom.removeEventListener('focusout', onBlur)
      dispose()
      holder.remove()
    },
  }
}
