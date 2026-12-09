import type { Context } from '@topos/cordis'
import type { HostMarkdownSyntax } from '@topos/markdown/host'
import { wikilinkParser } from '../shared/wikilink-parser.ts'

/** Wikilinks in the metadata index: each `[[target]]` is a link resolved by name. */
export const wikilinkHostSyntax: HostMarkdownSyntax = {
  id: 'obsidian.wikilink',
  parser: wikilinkParser,
  extract: {
    WikiLink(node, text, meta) {
      const target = node.getChild('WikiLinkTarget')
      if (!target) return
      meta.links.push({ kind: 'wikilink', link: text.slice(target.from, target.to), from: target.from, to: target.to })
    },
  },
}

/** `[[wikilinks]]` on the host: indexed as links. */
export function wikilinksHost(ctx: Context) {
  ctx.markdownHost.registerSyntax(wikilinkHostSyntax)
}
wikilinksHost.inject = ['markdownHost']

/** Obsidian's Markdown syntax on the host. */
export function obsidianSyntaxHost(ctx: Context) {
  ctx.use(wikilinksHost)
}
