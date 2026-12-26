import type { Context } from '@topos/cordis'
import { linkPreviews } from './preview.ts'
import { followWikilink, wikilinkSyntax } from './wikilink.ts'
import { embedPostProcessor } from './embed.ts'
import { calloutFoldSyntax } from './callout.ts'
import { blockIdSyntax, commentSyntax, footnoteSyntax, highlightSyntax, tagSyntax } from './marks.ts'

export {
  wikilinkSyntax,
  wikilinkParser,
  wikilinkDecorations,
  wikilinkCompletion,
  findWikilinks,
  followWikilink,
  linktextFor,
  type WikilinkNode,
} from './wikilink.ts'
export { EmbedWidget, embedPostProcessor, fillEmbed } from './embed.ts'
export {
  blockIdSyntax,
  commentSyntax,
  footnoteSyntax,
  highlightSyntax,
  markDecorations,
  markPlugin,
  tagSyntax,
  type MarkStyle,
} from './marks.ts'

const messages = {
  en: {
    'obsidian.embed.missing': '"{name}" could not be found.',
    'obsidian.link.create': 'There is no such note yet. Click to create it.',
  },
  zh: { 'obsidian.embed.missing': '找不到「{name}」。', 'obsidian.link.create': '还没有这篇笔记，点击新建' },
}

/** `[[wikilinks]]` and `![[embeds]]`: parsing, live preview, rendering, following, completion and hover previews. */
export function wikilinks(ctx: Context) {
  ctx.i18n.define(messages)
  ctx.markdown.registerSyntax(wikilinkSyntax(ctx))
  ctx.markdown.registerPostProcessor(
    'obsidian.embeds',
    embedPostProcessor(ctx, (target, sourcePath) => {
      void followWikilink(ctx, target, sourcePath).catch((error: unknown) => ctx.logger('wikilink').warn(error))
    }),
  )
  ctx.use(linkPreviews)
}
wikilinks.inject = ['markdown', 'links', 'views', 'workspace', 'vault', 'fs', 'remote', 'i18n']

/** `==highlight==`, `#tags`, `^block-ids`, footnotes and `%%comments%%`. */
export function obsidianMarks(ctx: Context) {
  ctx.markdown.registerSyntax(highlightSyntax)
  ctx.markdown.registerSyntax(tagSyntax(ctx))
  ctx.markdown.registerSyntax(blockIdSyntax)
  ctx.markdown.registerSyntax(footnoteSyntax)
  ctx.markdown.registerSyntax(commentSyntax)
  ctx.markdown.registerSyntax(calloutFoldSyntax)
}
obsidianMarks.inject = ['markdown', 'workspace']

/**
 * Obsidian's Markdown syntax, each kind a plugin of its own that only uses
 * the Markdown service's public syntax extension point.
 */
export function obsidianSyntax(ctx: Context) {
  ctx.use(wikilinks)
  ctx.use(obsidianMarks)
}
