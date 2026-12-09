import type { Context } from '@topos/cordis'
import { MarkdownService } from './service.ts'
import { MarkdownView } from './MarkdownView.tsx'
import { linkPostProcessor } from './render.ts'

export { MarkdownService, type MarkdownSyntax } from './service.ts'
export { MarkdownDocument, type MarkdownViewState } from './document.ts'
export { MarkdownView } from './MarkdownView.tsx'
export { imageUrl, linkPostProcessor, mountRendered, renderMarkdown, type PostProcessor, type RenderInfo } from './render.ts'
export { MarkdownPreview } from './MarkdownPreview.tsx'

const messages = {
  en: {
    'markdown.error.missing': 'This file no longer exists.',
    'markdown.error.open': 'This file could not be opened: {message}',
  },
  zh: {
    'markdown.error.missing': '这个文件已经不存在了。',
    'markdown.error.open': '无法打开这个文件：{message}',
  },
}

/** The `.md` page view. */
export function markdownView(ctx: Context) {
  ctx.i18n.define(messages)
  ctx.views.register({ id: 'markdown.page', extensions: ['md'], mode: 'page', component: MarkdownView })
  ctx.markdown.registerPostProcessor('markdown.links', linkPostProcessor(ctx))
}
markdownView.inject = ['i18n', 'views', 'markdown', 'fs', 'vault', 'workspace', 'remote']

/** The Markdown package's client side: the `ctx.markdown` service and the `.md` view. */
export function markdownClient(ctx: Context) {
  ctx.use(MarkdownService)
  ctx.use(markdownView)
}
