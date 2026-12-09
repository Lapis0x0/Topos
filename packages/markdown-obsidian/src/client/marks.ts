import { syntaxTree } from '@codemirror/language'
import { RangeSetBuilder, type EditorState } from '@codemirror/state'
import { Decoration, EditorView, ViewPlugin, type DecorationSet, type ViewUpdate } from '@codemirror/view'
import type { Context } from '@topos/cordis'
import { openSearch } from '@topos/core/client'
import { editorConfigOf } from '@topos/markdown-editor'
import type { MarkdownSyntax } from '@topos/markdown/client'
import { blockIdParser, commentParser, footnoteParser, highlightParser, tagName, tagParser } from '../shared/syntax.ts'

export interface MarkStyle {
  /** The node to style. */
  node: string
  className: string
  /** Child nodes hidden while the selection is outside the node (live preview only). */
  conceal?: string
  attributes?: (text: string) => Record<string, string>
}

/**
 * Live-preview decorations for inline nodes: each gets its class, and its
 * delimiter children are hidden unless the selection touches the node or the
 * editor is in source mode, the way the editor treats `**bold**`.
 */
export function markDecorations(
  state: EditorState,
  ranges: readonly { from: number; to: number }[],
  styles: readonly MarkStyle[],
): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>()
  const source = editorConfigOf(state).mode === 'source'
  const selection = state.selection.ranges
  const byNode = new Map(styles.map((s) => [s.node, s]))
  for (const range of ranges) {
    syntaxTree(state).iterate({
      from: range.from,
      to: range.to,
      enter(ref) {
        const style = byNode.get(ref.name)
        if (!style) return
        const attributes = style.attributes?.(state.sliceDoc(ref.from, ref.to))
        const mark = Decoration.mark({ class: style.className, attributes })
        const editing = source || selection.some((s) => s.from <= ref.to && s.to >= ref.from)
        const hidden: { from: number; to: number }[] = []
        if (style.conceal && !editing) {
          for (let child = ref.node.firstChild; child; child = child.nextSibling) if (child.name === style.conceal) hidden.push(child)
        }
        // RangeSetBuilder needs ranges in order: hidden marks and the styled text between them
        let at = ref.from
        for (const part of hidden) {
          if (part.from > at) builder.add(at, part.from, mark)
          builder.add(part.from, part.to, Decoration.replace({}))
          at = part.to
        }
        if (ref.to > at) builder.add(at, ref.to, mark)
        return false
      },
    })
  }
  return builder.finish()
}

/** A view plugin showing `styles` in the editor. */
export function markPlugin(styles: readonly MarkStyle[]) {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet

      constructor(view: EditorView) {
        this.decorations = markDecorations(view.state, view.visibleRanges, styles)
      }

      update(update: ViewUpdate) {
        if (
          update.docChanged ||
          update.viewportChanged ||
          update.selectionSet ||
          syntaxTree(update.startState) !== syntaxTree(update.state) ||
          editorConfigOf(update.startState).mode !== editorConfigOf(update.state).mode
        ) {
          this.decorations = markDecorations(update.state, update.view.visibleRanges, styles)
        }
      }
    },
    { decorations: (plugin) => plugin.decorations },
  )
}

/** `==highlight==`. */
export const highlightSyntax: MarkdownSyntax = {
  id: 'obsidian.highlight',
  parser: highlightParser,
  extensions: markPlugin([{ node: 'Highlight', className: 'topos-highlight', conceal: 'HighlightMark' }]),
  render: {
    Highlight: (node, h) => `<mark>${h.inline(node, node.from + 2, node.to - 2)}</mark>`,
  },
}

/** `#tags`: styled, and a click searches the vault for the tag. */
export function tagSyntax(ctx: Context): MarkdownSyntax {
  return {
    id: 'obsidian.tag',
    parser: tagParser,
    extensions: [
      markPlugin([{ node: 'Hashtag', className: 'topos-tag', attributes: (text) => ({ 'data-tag': tagName(text) }) }]),
      EditorView.domEventHandlers({
        mousedown(event, view) {
          if (event.button !== 0) return false
          const element = (event.target as HTMLElement | null)?.closest?.('.topos-tag')
          const tag = element?.getAttribute('data-tag')
          if (!element || !tag) return false
          // like a link: a click searches unless the cursor is already in the tag (then it edits)
          const pos = view.posAtDOM(element)
          const editing = view.state.selection.ranges.some((s) => s.from <= pos + tag.length + 1 && s.to >= pos)
          const reading = editorConfigOf(view.state).mode === 'reading'
          if (editing && !reading && !(event.metaKey || event.ctrlKey)) return false
          event.preventDefault()
          openSearch(ctx, `#${tag}`)
          return true
        },
      }),
    ],
    render: {
      Hashtag: (node, h) => {
        const text = h.text(node)
        return `<a class="topos-tag" data-tag="${h.escape(tagName(text))}">${h.escape(text)}</a>`
      },
    },
  }
}

/** `^block-id`: dimmed in the editor, left out of rendered HTML. */
export const blockIdSyntax: MarkdownSyntax = {
  id: 'obsidian.block-id',
  parser: blockIdParser,
  extensions: markPlugin([{ node: 'BlockId', className: 'topos-block-id' }]),
  render: { BlockId: () => '' },
}

/** `[^1]` references (shown as superscripts) and `[^1]: text` definitions. */
export const footnoteSyntax: MarkdownSyntax = {
  id: 'obsidian.footnote',
  parser: footnoteParser,
  extensions: markPlugin([
    { node: 'FootnoteRef', className: 'topos-footnote-ref', conceal: 'FootnoteMark' },
    { node: 'FootnoteDefinition', className: 'topos-footnote-def' },
  ]),
  render: {
    FootnoteRef: (node, h) => {
      const label = h.escape(h.text(node.getChild('FootnoteLabel') ?? node))
      return `<sup class="topos-footnote-ref"><a href="#fn-${label}" id="fnref-${label}">${label}</a></sup>`
    },
    FootnoteDefinition: (node, h) => {
      const labelNode = node.getChild('FootnoteLabel')
      const label = h.escape(labelNode ? h.text(labelNode) : '')
      const marks = node.getChildren('FootnoteMark')
      const start = marks[1]?.to ?? node.from
      return `<div class="topos-footnote" id="fn-${label}"><span class="topos-footnote-label">${label}.</span> ${h.inline(node, start, node.to).trim()}</div>\n`
    },
  },
}

/** `%%comments%%`: dimmed in the editor, left out of rendered HTML. */
export const commentSyntax: MarkdownSyntax = {
  id: 'obsidian.comment',
  parser: commentParser,
  extensions: markPlugin([{ node: 'Comment', className: 'topos-comment' }]),
  render: { Comment: () => '' },
}
