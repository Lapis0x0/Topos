import type { Context } from '@topos/cordis'
import { wikilinkSyntax } from './wikilink.ts'

export {
  wikilinkSyntax,
  wikilinkParser,
  wikilinkDecorations,
  wikilinkCompletion,
  findWikilinks,
  followWikilink,
  linktextFor,
} from './wikilink.ts'

/** `[[wikilinks]]`: parsing, live preview, following and completion. */
export function wikilinks(ctx: Context) {
  ctx.markdown.registerSyntax(wikilinkSyntax(ctx))
}
wikilinks.inject = ['markdown', 'links', 'workspace', 'vault', 'fs']

/**
 * Obsidian's Markdown syntax, each kind a plugin of its own that only uses
 * the Markdown service's public syntax extension point.
 */
export function obsidianSyntax(ctx: Context) {
  ctx.use(wikilinks)
}
