import type { InlineContext, MarkdownConfig } from '@lezer/markdown'

const BANG = 33 // !
const BRACKET_OPEN = 91 // [
const BRACKET_CLOSE = 93 // ]
const PIPE = 124 // |
const NEWLINE = 10

/**
 * Parse `[[target|alias]]` whose `[[` starts at `open`, as a `node` element
 * starting at `start` (`open` for a link, the `!` for an embed).
 */
function parseWikilink(cx: InlineContext, node: string, start: number, open: number): number {
  let pipe = -1
  let close = -1
  for (let i = open + 2; i < cx.end - 1; i++) {
    const c = cx.char(i)
    if (c === NEWLINE) return -1
    if (c === BRACKET_OPEN && cx.char(i + 1) === BRACKET_OPEN) return -1
    if (c === BRACKET_CLOSE && cx.char(i + 1) === BRACKET_CLOSE) {
      close = i
      break
    }
    if (c === PIPE && pipe < 0) pipe = i
  }
  if (close < 0) return -1
  const targetEnd = pipe < 0 ? close : pipe
  if (targetEnd === open + 2) return -1
  const children = [cx.elt('WikiLinkMark', start, open + 2), cx.elt('WikiLinkTarget', open + 2, targetEnd)]
  if (pipe >= 0) {
    children.push(cx.elt('WikiLinkMark', pipe, pipe + 1))
    if (close > pipe + 1) children.push(cx.elt('WikiLinkAlias', pipe + 1, close))
  }
  children.push(cx.elt('WikiLinkMark', close, close + 2))
  return cx.addElement(cx.elt(node, start, close + 2, children))
}

/**
 * `[[target]]`, `[[target|alias]]` and the embed `![[target]]` as inline
 * syntax. The node `WikiLink` (or `WikiEmbed`) holds `WikiLinkMark` for each
 * `[[` (`![[`), `|` and `]]`, a `WikiLinkTarget` and an optional
 * `WikiLinkAlias`. An empty `[[]]`, a line break or a nested `[[` means it is
 * not a link.
 */
export const wikilinkParser: MarkdownConfig = {
  defineNodes: ['WikiLink', 'WikiEmbed', 'WikiLinkMark', 'WikiLinkTarget', 'WikiLinkAlias'],
  parseInline: [
    {
      name: 'WikiEmbed',
      before: 'Image',
      parse(cx, next, pos) {
        if (next !== BANG || cx.char(pos + 1) !== BRACKET_OPEN || cx.char(pos + 2) !== BRACKET_OPEN) return -1
        return parseWikilink(cx, 'WikiEmbed', pos, pos + 1)
      },
    },
    {
      name: 'WikiLink',
      before: 'Link',
      parse(cx, next, pos) {
        if (next !== BRACKET_OPEN || cx.char(pos + 1) !== BRACKET_OPEN) return -1
        return parseWikilink(cx, 'WikiLink', pos, pos)
      },
    },
  ],
}
