import type { MarkdownConfig } from '@lezer/markdown'

const EQUALS = 61 // =
const HASH = 35 // #
const CARET = 94 // ^
const PUNCTUATION = /[\p{P}\p{S}]/u

const HighlightDelim = { resolve: 'Highlight', mark: 'HighlightMark' }

/**
 * `==highlighted text==`. The node `Highlight` holds a `HighlightMark` for
 * each `==`. The delimiters follow the same flanking rules as `~~`
 * strikethrough, so `a == b` is not a highlight.
 */
export const highlightParser: MarkdownConfig = {
  defineNodes: ['Highlight', 'HighlightMark'],
  parseInline: [
    {
      name: 'Highlight',
      after: 'Emphasis',
      parse(cx, next, pos) {
        if (next !== EQUALS || cx.char(pos + 1) !== EQUALS || cx.char(pos + 2) === EQUALS) return -1
        const before = cx.slice(pos - 1, pos)
        const after = cx.slice(pos + 2, pos + 3)
        const spaceBefore = /\s|^$/.test(before)
        const spaceAfter = /\s|^$/.test(after)
        const punctBefore = PUNCTUATION.test(before)
        const punctAfter = PUNCTUATION.test(after)
        return cx.addDelimiter(
          HighlightDelim,
          pos,
          pos + 2,
          !spaceAfter && (!punctAfter || spaceBefore || punctBefore),
          !spaceBefore && (!punctBefore || spaceAfter || punctAfter),
        )
      },
    },
  ],
}

/** The characters a tag may contain after the `#`. */
const TAG = /^[\p{L}\p{N}\p{M}_/-]+/u

/**
 * `#tag` and `#nested/tag`, as Obsidian writes them: a `#` at the start or
 * after white space, then letters, digits, `_`, `-` or `/`, at least one of
 * them not a digit (`#123` is not a tag). The node is `Hashtag`.
 */
export const tagParser: MarkdownConfig = {
  defineNodes: ['Hashtag'],
  parseInline: [
    {
      name: 'Hashtag',
      parse(cx, next, pos) {
        if (next !== HASH || !/\s|^$/.test(cx.slice(pos - 1, pos))) return -1
        const match = TAG.exec(cx.slice(pos + 1, cx.end))
        if (!match || /^\d+$/.test(match[0])) return -1
        return cx.addElement(cx.elt('Hashtag', pos, pos + 1 + match[0].length))
      },
    },
  ],
}

/** The tag a `Hashtag` node's text names, without the `#`. */
export function tagName(text: string): string {
  return text.replace(/^#/, '')
}

const BLOCK_ID = /^[A-Za-z0-9-]+/

/**
 * `^block-id` at the end of a line, after a space: the id other notes link
 * to with `[[note#^block-id]]`. The node is `BlockId`.
 */
export const blockIdParser: MarkdownConfig = {
  defineNodes: ['BlockId'],
  parseInline: [
    {
      name: 'BlockId',
      parse(cx, next, pos) {
        if (next !== CARET || !/\s|^$/.test(cx.slice(pos - 1, pos))) return -1
        const match = BLOCK_ID.exec(cx.slice(pos + 1, cx.end))
        if (!match) return -1
        const end = pos + 1 + match[0].length
        const rest = cx.slice(end, cx.end)
        if (!/^[ \t]*(\n|$)/.test(rest)) return -1
        return cx.addElement(cx.elt('BlockId', pos, end))
      },
    },
  ],
}
