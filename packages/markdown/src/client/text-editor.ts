import { closeCompletion, completionStatus } from '@codemirror/autocomplete'
import type { Context } from '@topos/cordis'
import { createEditorState, mountEditor, type MarkdownEditor } from '@topos/markdown-editor'
import { configureEnvironment, ownEnvironment, vaultHost } from './editor-host.ts'
import { tooltipsInFront } from './tooltips.ts'

export interface TextEditorOptions {
  parent: HTMLElement
  /** The text to start with. For a note, what the caller last read: the shared text replaces it when it differs. */
  text: string
  /** The file the text belongs to: what its links and images resolve against, and where a pasted picture is kept. */
  sourcePath: string
  /** The text is the note at `sourcePath`: share it, and its saving, with every other editor on that note. */
  note?: boolean
  /** The person changed the text. */
  onChange?(text: string): void
}

/** An editor mounted by `createTextEditor`. */
export interface TextEditor {
  editor: MarkdownEditor
  dispose(): void
}

/**
 * A Markdown editor inside another view, there at once (a card opened for
 * typing), with every registered syntax and the vault's links and images. For
 * a whole page on a note use `MarkdownDocument`.
 */
export function createTextEditor(ctx: Context, options: TextEditorOptions): TextEditor {
  configureEnvironment(ctx)
  const model = options.note ? ctx.markdownFiles.acquire(options.sourcePath) : undefined
  const path = () => model?.path ?? options.sourcePath
  const state = createEditorState({
    doc: options.text,
    docPath: '/' + path(),
    syntax: ctx.markdown.syntaxes.getSnapshot(),
    environment: ownEnvironment(ctx),
    extensions: tooltipsInFront(),
    host: {
      onChange: (doc, isUserEdit) => {
        if (!isUserEdit) return
        model?.edited(mounted, doc)
        options.onChange?.(doc)
      },
      ...vaultHost(ctx, path),
    },
  })
  const mounted: MarkdownEditor = mountEditor(options.parent, state)
  let disposed = false
  const cleanups = [ctx.markdown.syntaxes.subscribe(() => mounted.setSyntax(ctx.markdown.syntaxes.getSnapshot()))]
  const focused = () => (ctx.markdown.activeEditor = mounted.view)
  mounted.view.dom.addEventListener('focusin', focused)
  // Escape right after typing would go to a list of completions still being
  // looked up, which nobody has seen: it is for the view around the editor.
  mounted.view.dom.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Escape' && completionStatus(mounted.view.state) === 'pending') closeCompletion(mounted.view)
    },
    true,
  )
  if (model) {
    cleanups.push(model.attach(mounted))
    model.load().then(
      () => disposed || mounted.setDoc(model.text),
      (error: unknown) => ctx.logger('markdown').warn(error),
    )
  }
  return {
    editor: mounted,
    dispose() {
      if (disposed) return
      disposed = true
      for (const cleanup of cleanups) cleanup()
      if (ctx.markdown.activeEditor === mounted.view) ctx.markdown.activeEditor = undefined
      mounted.destroy()
      if (model) void ctx.markdownFiles.release(model)
    },
  }
}
