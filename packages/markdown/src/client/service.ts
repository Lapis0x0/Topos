import { Service, type Context } from '@topos/cordis'
import type { EditorView } from '@codemirror/view'
import { Observable, inspectRegistrations } from '@topos/core/client'
import type { MarkdownSyntax } from '@topos/markdown-editor'
import type { PostProcessor } from './render.ts'

export type { MarkdownSyntax } from '@topos/markdown-editor'

declare module '@topos/cordis' {
  interface Context {
    markdown: MarkdownService
  }
}

/**
 * The Markdown service (`ctx.markdown`) other plugins build on. Its syntax
 * extension point is the only way to add Markdown syntax: a registered
 * syntax joins the grammar of every editor, open ones included, and leaves
 * it again when the registering plugin unloads.
 */
export class MarkdownService extends Service {
  readonly syntaxes = new Observable<readonly MarkdownSyntax[]>([])
  /** The editor that had the focus last, for commands run from outside it. */
  activeEditor?: EditorView
  private processors: { id: string; process: PostProcessor }[] = []

  constructor(ctx: Context) {
    super(ctx, 'markdown')
  }

  [inspectRegistrations]() {
    return [...this.syntaxes.getSnapshot().map((syntax) => syntax.id), ...this.processors.map((p) => `post:${p.id}`)]
  }

  /** The post-processors, in registration order. */
  postProcessors(): PostProcessor[] {
    return this.processors.map((p) => p.process)
  }

  /**
   * Add a step that finishes rendered Markdown in the page (fills embeds,
   * wires clicks). Returns a disposer; unloading the caller also removes it.
   */
  registerPostProcessor(id: string, process: PostProcessor): () => void {
    const entry = { id, process }
    return this.ctx.effect(() => {
      this.processors = [...this.processors, entry]
      return () => {
        this.processors = this.processors.filter((p) => p !== entry)
      }
    }, `markdown.registerPostProcessor(${id})`) as () => void
  }

  /** Add a Markdown syntax. Returns a disposer; unloading the caller also removes it. */
  registerSyntax(syntax: MarkdownSyntax): () => void {
    return this.ctx.effect(() => {
      if (this.syntaxes.getSnapshot().some((s) => s.id === syntax.id))
        throw new Error(`Markdown syntax "${syntax.id}" is already registered`)
      this.syntaxes.set([...this.syntaxes.getSnapshot(), syntax])
      return () => this.syntaxes.set(this.syntaxes.getSnapshot().filter((s) => s !== syntax))
    }, `markdown.registerSyntax(${syntax.id})`) as () => void
  }
}
