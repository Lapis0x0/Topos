import type { MarkdownConfig } from '@lezer/markdown'

const BRACKET_OPEN = 91 // [
const BRACKET_CLOSE = 93 // ]
const PIPE = 124 // |
const NEWLINE = 10

/**
 * `[[target]]` and `[[target|alias]]` as inline syntax. The node `WikiLink`
 * holds `WikiLinkMark` for each `[[`, `|` and `]]`, a `WikiLinkTarget` and an
 * optional `WikiLinkAlias`. An empty `[[]]`, a line break or a nested `[[`
 * means it is not a link.
 */
export const wikilinkParser: MarkdownConfig = {
  defineNodes: ['WikiLink', 'WikiLinkMark', 'WikiLinkTarget', 'WikiLinkAlias'],
  parseInline: [
    {
      name: 'WikiLink',
      before: 'Link',
      parse(cx, next, pos) {
        if (next !== BRACKET_OPEN || cx.char(pos + 1) !== BRACKET_OPEN) return -1
        let pipe = -1
        let close = -1
        for (let i = pos + 2; i < cx.end - 1; i++) {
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
        if (targetEnd === pos + 2) return -1
        const children = [cx.elt('WikiLinkMark', pos, pos + 2), cx.elt('WikiLinkTarget', pos + 2, targetEnd)]
        if (pipe >= 0) {
          children.push(cx.elt('WikiLinkMark', pipe, pipe + 1))
          if (close > pipe + 1) children.push(cx.elt('WikiLinkAlias', pipe + 1, close))
        }
        children.push(cx.elt('WikiLinkMark', close, close + 2))
        return cx.addElement(cx.elt('WikiLink', pos, close + 2, children))
      },
    },
  ],
}
