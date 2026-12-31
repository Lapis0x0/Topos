import type { Context } from '@topos/cordis'
import { MarkdownService } from './service.ts'
import { MarkdownFiles } from './files.ts'
import { MarkdownView } from './MarkdownView.tsx'
import { MarkdownCard } from './MarkdownCard.tsx'
import { linkPostProcessor } from './render.ts'
import { summarizeNote } from './summary.ts'
import { markdownFormats } from './format.ts'

export { MarkdownService, type MarkdownSyntax } from './service.ts'
export { MarkdownDocument, type MarkdownViewState } from './document.ts'
export { MarkdownFiles, MarkdownFileModel } from './files.ts'
export { MarkdownView } from './MarkdownView.tsx'
export { MarkdownCard } from './MarkdownCard.tsx'
export {
  imageUrl,
  linkPostProcessor,
  mountRendered,
  renderMarkdown,
  type PostProcessor,
  type RenderInfo,
  type RenderLayout,
} from './render.ts'
export { createTextEditor, type TextEditor, type TextEditorOptions } from './text-editor.ts'
export { MarkdownPreview } from './MarkdownPreview.tsx'
export { summarizeNote, type NoteSummary } from './summary.ts'

const messages = {
  en: {
    'markdown.error.missing': 'This file no longer exists.',
    'markdown.error.open': 'This file could not be opened: {message}',
    'markdown.title.label': 'Note title',
    'markdown.title.invalid': 'A name cannot start with a dot or contain / \\ # ^ [ ] |',
    'markdown.title.exists': 'There is already a note called “{name}” in this folder.',
    'markdown.title.failed': 'The note could not be renamed to “{name}”.',
    'markdown.words': '{count} words',
    'markdown.format.bold': 'Bold',
    'markdown.format.italic': 'Italic',
    'markdown.format.strikethrough': 'Strikethrough',
    'markdown.format.code': 'Inline code',
    'markdown.format.link': 'Insert link',
    'markdown.mode.live': 'Editing',
    'markdown.mode.source': 'Source',
    'markdown.mode.reading': 'Reading',
    'markdown.view.page': 'Markdown editor',
    'markdown.view.card': 'Markdown note',
    'markdown.pending.keep': 'Keep',
    'markdown.pending.undo': 'Undo',
    'markdown.pending.place': 'Change by the AI · {index} of {count}',
    'markdown.card.noSection': 'This note has no “{name}”.',
  },
  zh: {
    'markdown.error.missing': '这个文件已经不存在了。',
    'markdown.error.open': '无法打开这个文件：{message}',
    'markdown.title.label': '笔记标题',
    'markdown.title.invalid': '名字不能以点开头，也不能包含 / \\ # ^ [ ] |',
    'markdown.title.exists': '这个文件夹里已经有一篇「{name}」。',
    'markdown.title.failed': '没能改名为「{name}」。',
    'markdown.words': '{count} 字',
    'markdown.format.bold': '加粗',
    'markdown.format.italic': '斜体',
    'markdown.format.strikethrough': '删除线',
    'markdown.format.code': '行内代码',
    'markdown.format.link': '插入链接',
    'markdown.mode.live': '编辑',
    'markdown.mode.source': '源码',
    'markdown.mode.reading': '阅读',
    'markdown.view.page': 'Markdown 编辑器',
    'markdown.view.card': 'Markdown 笔记',
    'markdown.pending.keep': '留下',
    'markdown.pending.undo': '撤回',
    'markdown.pending.place': 'AI 的改动 · 第 {index} 处，共 {count} 处',
    'markdown.card.noSection': '这篇笔记里没有「{name}」',
  },
}

/** The `.md` views: the editor as a page, the rendered note as a card. */
export function markdownView(ctx: Context) {
  ctx.i18n.define(messages)
  const md = [{ file: ['md'] }] as const
  ctx.views.register({
    id: 'markdown.page',
    title: () => ctx.i18n.t('markdown.view.page'),
    patterns: md,
    scale: 'page',
    component: MarkdownView,
  })
  ctx.views.register({
    id: 'markdown.card',
    title: () => ctx.i18n.t('markdown.view.card'),
    patterns: md,
    scale: 'card',
    component: MarkdownCard,
  })
  ctx.markdown.registerPostProcessor('markdown.links', linkPostProcessor(ctx))
}
markdownView.inject = [
  'i18n',
  'views',
  'markdown',
  'markdownFiles',
  'fs',
  'vault',
  'vaultOps',
  'workspace',
  'remote',
  'actions',
  'pendingEdits',
]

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
    // `^id` is a block, anything else a heading (see `locateSubpath`)
    fragment: (fragment) => (fragment.startsWith('^') ? { icon: 'link', title: fragment } : { icon: 'outline', title: fragment }),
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
  ctx.use(MarkdownFiles)
  ctx.use(markdownView)
  ctx.use(markdownFileType)
  ctx.use(markdownFormats)
}
