import type { Context } from '@topos/cordis'
import { MarkdownService } from './service.ts'
import { MarkdownView } from './MarkdownView.tsx'
import { linkPostProcessor } from './render.ts'
import { summarizeNote } from './summary.ts'

export { MarkdownService, type MarkdownSyntax } from './service.ts'
export { MarkdownDocument, type MarkdownViewState } from './document.ts'
export { MarkdownView } from './MarkdownView.tsx'
export { imageUrl, linkPostProcessor, mountRendered, renderMarkdown, type PostProcessor, type RenderInfo } from './render.ts'
export { MarkdownPreview } from './MarkdownPreview.tsx'
export { summarizeNote, type NoteSummary } from './summary.ts'

const messages = {
  en: {
    'markdown.error.missing': 'This file no longer exists.',
    'markdown.error.open': 'This file could not be opened: {message}',
    'markdown.words': '{count} words',
  },
  zh: {
    'markdown.error.missing': '这个文件已经不存在了。',
    'markdown.error.open': '无法打开这个文件：{message}',
    'markdown.words': '{count} 字',
  },
}

/** The `.md` page view. */
export function markdownView(ctx: Context) {
  ctx.i18n.define(messages)
  ctx.views.register({ id: 'markdown.page', extensions: ['md'], mode: 'page', component: MarkdownView })
  ctx.markdown.registerPostProcessor('markdown.links', linkPostProcessor(ctx))
}
markdownView.inject = ['i18n', 'views', 'markdown', 'fs', 'vault', 'workspace', 'remote']

/**
 * How notes are described wherever they show: the note icon, no `.md` in
 * titles, no icon in references (notes are the default kind of thing), and a
 * word count and preview for rows and cards that ask for details.
 */
export function markdownFileType(ctx: Context) {
  ctx.i18n.define(messages)
  ctx.addresses.registerFileType({
    id: 'markdown',
    extensions: ['md'],
    icon: 'note',
    hideExtension: true,
    iconInReferences: false,
    details(path, emit) {
      let stopped = false
      const load = async () => {
        try {
          const { words, preview } = summarizeNote(new TextDecoder().decode(await ctx.fs.read(path)))
          if (!stopped) emit({ meta: ctx.i18n.t('markdown.words', { count: words }), preview })
        } catch {
          // The file went away or cannot be read; its descriptor already says so.
        }
      }
      void load()
      const off = ctx.on('fs/changed', (changes) => {
        if (changes.some((change) => change.path === path)) void load()
      })
      return () => {
        stopped = true
        off()
      }
    },
  })
}
markdownFileType.inject = ['addresses', 'fs', 'i18n']

/** The Markdown package's client side: the `ctx.markdown` service, the `.md` view and how notes are described. */
export function markdownClient(ctx: Context) {
  ctx.use(MarkdownService)
  ctx.use(markdownView)
  ctx.use(markdownFileType)
}
