import type { SyntaxNode } from '@lezer/common'
import type { Context } from '@topos/cordis'
import type { FileMetadata } from '@topos/core/host'
import type { HostMarkdownSyntax } from '@topos/markdown/host'
import { blockIdParser, tagName, tagParser } from '../shared/syntax.ts'
import { wikilinkParser } from '../shared/wikilink-parser.ts'

function addWikilink(kind: 'wikilink' | 'embed') {
  return (node: SyntaxNode, text: string, meta: FileMetadata) => {
    const target = node.getChild('WikiLinkTarget')
    if (!target) return
    meta.links.push({ kind, link: text.slice(target.from, target.to), from: target.from, to: target.to })
  }
}

/** Wikilinks in the metadata index: each `[[target]]` is a link and each `![[target]]` an embed, resolved by name. */
export const wikilinkHostSyntax: HostMarkdownSyntax = {
  id: 'obsidian.wikilink',
  parser: wikilinkParser,
  extract: { WikiLink: addWikilink('wikilink'), WikiEmbed: addWikilink('embed') },
}

/** `#tags` in the index, next to the frontmatter's `tags`. */
export const tagHostSyntax: HostMarkdownSyntax = {
  id: 'obsidian.tag',
  parser: tagParser,
  extract: {
    Hashtag(node, text, meta) {
      const tag = tagName(text.slice(node.from, node.to))
      if (!meta.tags.includes(tag)) meta.tags.push(tag)
    },
  },
}

/** `^block-id`s in the index, located at the start of the block they end. */
export const blockIdHostSyntax: HostMarkdownSyntax = {
  id: 'obsidian.block-id',
  parser: blockIdParser,
  extract: {
    BlockId(node, text, meta) {
      meta.blocks.push({ id: text.slice(node.from + 1, node.to), from: node.parent?.from ?? node.from, to: node.to })
    },
  },
}

/** `[[wikilinks]]` and `![[embeds]]` on the host: indexed as links. */
export function wikilinksHost(ctx: Context) {
  ctx.markdownHost.registerSyntax(wikilinkHostSyntax)
}
wikilinksHost.inject = ['markdownHost']

/** `#tags` and `^block-ids` on the host. */
export function obsidianMarksHost(ctx: Context) {
  ctx.markdownHost.registerSyntax(tagHostSyntax)
  ctx.markdownHost.registerSyntax(blockIdHostSyntax)
}
obsidianMarksHost.inject = ['markdownHost']

/** Obsidian's Markdown syntax on the host. */
export function obsidianSyntaxHost(ctx: Context) {
  ctx.use(wikilinksHost)
  ctx.use(obsidianMarksHost)
}
