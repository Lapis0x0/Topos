import type { Context } from '@topos/cordis'
import { EditorView } from '@codemirror/view'
import { createEditorState, mountEditor, openMarkdownText, type EditorMode, type MarkdownEditor } from '@topos/markdown-editor'
import type { MarkdownFileModel } from './files.ts'
import { pendingMarks, showPending } from './pending-marks.ts'
import { tooltipsInFront } from './tooltips.ts'
import { configureEnvironment, ownEnvironment, vaultHost } from './editor-host.ts'

/** What a Markdown tab remembers between sessions. */
export interface MarkdownViewState {
  anchor: number
  head: number
  /**
   * What is at the top of the view: a position in the text, and how many
   * pixels past the top of its block. Not the scroll offset itself, which
   * means another place once the lines above are measured. Absent at the very top.
   */
  top?: { pos: number; offset: number }
  /** How the page is shown. Absent for editing with live preview. */
  mode?: EditorMode
}

export interface MarkdownDocumentOptions {
  ctx: Context
  path: string
  parent: HTMLElement
  state: MarkdownViewState | undefined
  mode?: EditorMode
  onStateChange(state: MarkdownViewState): void
}

/** How far below the top of the view, in pixels, reading is taken to happen. */
const READING_OFFSET = 120

/**
 * One editor on a Markdown file, for one view: mounts the editor, keeps its
 * caret and scroll for the view's state, follows the registered syntaxes,
 * and answers the editor's links, images and attachments. The file itself
 * (loading, saving, changes made elsewhere, other editors on it) belongs to
 * the shared `MarkdownFileModel` from `ctx.markdownFiles`.
 */
export class MarkdownDocument {
  private editor?: MarkdownEditor
  private model: MarkdownFileModel
  private disposed = false
  private cleanups: (() => void)[] = []
  /** A line asked to be revealed before the editor existed. */
  private pendingReveal?: number
  private pendingFocus = false
  private mode: EditorMode

  constructor(private options: MarkdownDocumentOptions) {
    this.mode = options.mode ?? 'live'
    this.model = options.ctx.markdownFiles.acquire(options.path)
  }

  private get path(): string {
    return this.model.path
  }

  /** Load the file and mount the editor. Rejects with the read error when the file cannot be opened. */
  async open(): Promise<void> {
    const { ctx, parent, state } = this.options
    configureEnvironment(ctx)
    const text = await this.model.load()
    if (this.disposed) return
    const editorState = createEditorState({
      doc: text,
      docPath: '/' + this.path,
      mode: this.mode,
      selection: state && state.head <= text.length && state.anchor <= text.length ? { anchor: state.anchor, head: state.head } : undefined,
      syntax: ctx.markdown.syntaxes.getSnapshot(),
      environment: ownEnvironment(ctx),
      extensions: [
        tooltipsInFront(),
        pendingMarks({
          labels: () => ({
            keep: ctx.i18n.t('markdown.pending.keep'),
            undo: ctx.i18n.t('markdown.pending.undo'),
            place: (index, count) => ctx.i18n.t('markdown.pending.place', { index, count }),
          }),
          onChange: (original) => ctx.pendingEdits.set(this.path, original && original.toString()),
        }),
      ],
      host: {
        onChange: (doc, isUserEdit) => {
          // Only transactions carrying a `userEvent` count as edits; anything that changes
          // the text on the user's behalf (completion, commands) must set one or it is never saved.
          // Text copied in from another editor on the file is not an edit here.
          if (isUserEdit && this.editor) this.model.edited(this.editor, doc)
        },
        onMoved: () => this.reportState(),
        ...vaultHost(ctx, () => this.path),
      },
    })
    const editor = mountEditor(parent, editorState)
    this.editor = editor
    // another editor may have changed the text while this one was being built
    editor.setDoc(this.model.text)
    this.cleanups.push(this.model.attach(editor))
    // the editor tells of a move only when it draws other lines; where a scroll came to rest counts too
    const { scrollDOM } = editor.view
    const onScroll = () => this.reportState()
    scrollDOM.addEventListener('scroll', onScroll, { passive: true })
    editor.view.dom.addEventListener('focusin', () => (ctx.markdown.activeEditor = editor.view))
    this.cleanups.push(() => scrollDOM.removeEventListener('scroll', onScroll))
    if (state?.top && this.pendingReveal === undefined) this.restoreTop(state.top)
    if (this.pendingReveal !== undefined) this.reveal(this.pendingReveal)
    if (this.pendingFocus) this.focus()
    // a mode taken over from the tab's last page is not in this one's state yet
    if (this.mode !== 'live') this.reportState()
    const follow = () => {
      const original = ctx.pendingEdits.originals.getSnapshot().get(this.path)
      showPending(editor.view, original === undefined ? null : this.model.originalOf(openMarkdownText(original).text))
    }
    follow()
    this.cleanups.push(ctx.pendingEdits.originals.subscribe(follow))
    this.cleanups.push(ctx.markdown.syntaxes.subscribe(() => editor.setSyntax(ctx.markdown.syntaxes.getSnapshot())))
  }

  /** The editor, once open. */
  get view(): MarkdownEditor | undefined {
    return this.editor
  }

  /**
   * The 0-based line being read: the one a little below the top of the view,
   * or the last once the end is in sight. Undefined until the file is open.
   */
  readingLine(): number | undefined {
    const view = this.editor?.view
    if (!view) return undefined
    const { scrollTop, scrollHeight, clientHeight } = view.scrollDOM
    const { doc } = view.state
    if (scrollTop > 0 && scrollTop + clientHeight > scrollHeight - 2) return doc.lines - 1
    const height = view.scrollDOM.getBoundingClientRect().top + READING_OFFSET - view.documentTop
    return doc.lineAt(view.lineBlockAtHeight(Math.max(0, height)).from).number - 1
  }

  /** Show the page another way, with what is at its top still there. */
  setMode(mode: EditorMode): void {
    if (mode === this.mode) return
    this.mode = mode
    if (!this.editor) return
    const top = this.top()
    this.editor.setMode(mode)
    if (top) this.restoreTop(top)
    this.reportState()
  }

  /** The view became visible again: let CodeMirror measure itself. */
  shown(): void {
    this.editor?.view.requestMeasure()
  }

  /** Save now if the file has unsaved edits. */
  flush(): Promise<void> {
    return this.model.flush()
  }

  /** Put the cursor at the start of a 0-based line and scroll it to the middle (once the file is open). */
  reveal(line: number): void {
    const view = this.editor?.view
    if (!view) {
      this.pendingReveal = line
      return
    }
    const target = view.state.doc.line(Math.min(Math.max(line + 1, 1), view.state.doc.lines))
    view.dispatch({ selection: { anchor: target.from }, effects: EditorView.scrollIntoView(target.from, { y: 'center' }) })
    view.focus()
  }

  /** Put the caret in the text (once the file is open), where it was last. */
  focus(): void {
    const view = this.editor?.view
    if (!view) {
      this.pendingFocus = true
      return
    }
    // the properties are fields of their own: the text starts after them
    const properties = /^---\r?\n(?:[\s\S]*?\r?\n)?---[ \t]*\r?\n/.exec(view.state.doc.sliceString(0, 20_000))?.[0].length ?? 0
    if (view.state.selection.main.head < properties) view.dispatch({ selection: { anchor: Math.min(properties, view.state.doc.length) } })
    view.focus()
  }

  /**
   * Scroll `top` back to the top. Heights off screen are estimates until they
   * are drawn, so the place is looked up again for a few frames, or until the
   * person scrolls.
   */
  private restoreTop({ pos, offset }: NonNullable<MarkdownViewState['top']>): void {
    const { view } = this.editor!
    const scroller = view.scrollDOM
    let frames = 8
    const stop = () => {
      frames = 0
    }
    const place = () => {
      if (this.disposed || frames-- <= 0) return end()
      const block = view.lineBlockAt(Math.min(pos, view.state.doc.length))
      const wanted = view.documentPadding.top + block.top + offset
      if (Math.abs(scroller.scrollTop - wanted) > 1) scroller.scrollTop = wanted
      requestAnimationFrame(place)
    }
    const events = ['wheel', 'pointerdown', 'keydown'] as const
    const end = () => events.forEach((type) => scroller.removeEventListener(type, stop))
    events.forEach((type) => scroller.addEventListener(type, stop, { passive: true }))
    place()
  }

  /** Tear the editor down and let go of the file, which saves if this was its last view. */
  async dispose(): Promise<void> {
    if (this.disposed) return
    this.disposed = true
    const { markdown } = this.options.ctx
    if (this.editor && markdown.activeEditor === this.editor.view) markdown.activeEditor = undefined
    for (const cleanup of this.cleanups.splice(0)) cleanup()
    try {
      await this.options.ctx.markdownFiles.release(this.model)
    } finally {
      this.editor?.destroy()
    }
  }

  /** What is at the top of the view (see `MarkdownViewState.top`). */
  private top(): MarkdownViewState['top'] {
    const { view } = this.editor!
    const { scrollTop } = view.scrollDOM
    if (scrollTop <= 0) return undefined
    const block = view.lineBlockAtHeight(Math.max(0, scrollTop - view.documentPadding.top))
    return { pos: block.from, offset: scrollTop - view.documentPadding.top - block.top }
  }

  private reportState(): void {
    if (!this.editor) return
    const { anchor, head } = this.editor.view.state.selection.main
    const top = this.top()
    this.options.onStateChange({ anchor, head, ...(top && { top }), ...(this.mode !== 'live' && { mode: this.mode }) })
  }
}
