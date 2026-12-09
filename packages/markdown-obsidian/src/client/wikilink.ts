import { syntaxTree } from '@codemirror/language'
import { RangeSetBuilder, type EditorState } from '@codemirror/state'
import { Decoration, EditorView, ViewPlugin, type DecorationSet, type ViewUpdate } from '@codemirror/view'
import type { Completion, CompletionContext, CompletionResult } from '@codemirror/autocomplete'
import type { Context } from '@topos/cordis'
import { dirname, extname, linktextFor, normalizeVaultPath, splitLinktext } from '@topos/core/client'
import { editorConfigOf } from '@topos/markdown-editor'
import type { MarkdownSyntax } from '@topos/markdown/client'
import { wikilinkParser } from '../shared/wikilink-parser.ts'

export { wikilinkParser }

/** One wikilink found in the syntax tree. */
export interface WikilinkNode {
  from: number
  to: number
  target: string
  targetFrom: number
  targetTo: number
  /** Start of the alias text, or -1 without an alias. */
  aliasFrom: number
}

/** Every wikilink between `from` and `to`. */
export function findWikilinks(state: EditorState, from = 0, to = state.doc.length): WikilinkNode[] {
  const found: WikilinkNode[] = []
  syntaxTree(state).iterate({
    from,
    to,
    enter(node) {
      if (node.name !== 'WikiLink') return
      const target = node.node.getChild('WikiLinkTarget')
      const alias = node.node.getChild('WikiLinkAlias')
      if (!target) return false
      found.push({
        from: node.from,
        to: node.to,
        target: state.sliceDoc(target.from, target.to),
        targetFrom: target.from,
        targetTo: target.to,
        aliasFrom: alias ? alias.from : -1,
      })
      return false
    },
  })
  return found
}

const linkMark = (target: string) => Decoration.mark({ class: 'topos-wikilink', attributes: { 'data-wikilink': target } })
const hidden = Decoration.replace({})

/**
 * The live-preview decorations: every wikilink is styled as a link; one that
 * the selection does not touch hides its brackets (and its target when it has
 * an alias), like Obsidian. Source mode shows the brackets everywhere.
 */
export function wikilinkDecorations(state: EditorState, ranges: readonly { from: number; to: number }[]): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>()
  const reveal = editorConfigOf(state).mode === 'source'
  const selection = state.selection.ranges
  for (const range of ranges) {
    for (const link of findWikilinks(state, range.from, range.to)) {
      const editing = reveal || selection.some((s) => s.from <= link.to && s.to >= link.from)
      if (editing) {
        builder.add(link.from, link.to, linkMark(link.target))
        continue
      }
      const shownFrom = link.aliasFrom >= 0 ? link.aliasFrom : link.targetFrom
      const shownTo = link.to - 2
      builder.add(link.from, shownFrom, hidden)
      if (shownTo > shownFrom) builder.add(shownFrom, shownTo, linkMark(link.target))
      builder.add(shownTo, link.to, hidden)
    }
  }
  return builder.finish()
}

const preview = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet

    constructor(view: EditorView) {
      this.decorations = wikilinkDecorations(view.state, view.visibleRanges)
    }

    update(update: ViewUpdate) {
      if (
        update.docChanged ||
        update.viewportChanged ||
        update.selectionSet ||
        syntaxTree(update.startState) !== syntaxTree(update.state) ||
        editorConfigOf(update.startState).mode !== editorConfigOf(update.state).mode
      ) {
        this.decorations = wikilinkDecorations(update.state, update.view.visibleRanges)
      }
    }
  },
  { decorations: (plugin) => plugin.decorations },
)

/** The vault path of the editor's document (`docPath` is the vault path with a leading slash). */
function sourcePathOf(state: EditorState): string {
  return (editorConfigOf(state).docPath ?? '/').replace(/^\/+/, '')
}

/**
 * Follow a wikilink: open the file it resolves to; when nothing matches,
 * create the note at the vault root and open it, as Obsidian does.
 */
export async function followWikilink(ctx: Context, target: string, sourcePath: string): Promise<void> {
  const resolved = await ctx.links.resolve(target, sourcePath)
  if (resolved) {
    ctx.workspace.open(resolved.path)
    return
  }
  const { linkpath } = splitLinktext(target)
  if (!linkpath) return
  let path: string
  try {
    path = normalizeVaultPath(extname(linkpath) ? linkpath : `${linkpath}.md`)
  } catch {
    return
  }
  if (!(await ctx.fs.stat(path))) await ctx.fs.write(path, new Uint8Array())
  ctx.workspace.open(path)
}

function clickHandler(ctx: Context) {
  return EditorView.domEventHandlers({
    mousedown(event, view) {
      if (event.button !== 0) return false
      const element = (event.target as HTMLElement | null)?.closest?.('.topos-wikilink')
      const target = element?.getAttribute('data-wikilink')
      if (!element || target == null) return false
      const pos = view.posAtDOM(element)
      const link = findWikilinks(view.state, pos, pos).find((l) => l.from <= pos && pos <= l.to)
      const concealed = link !== undefined && !view.state.selection.ranges.some((s) => s.from <= link.to && s.to >= link.from)
      const reading = editorConfigOf(view.state).mode === 'reading'
      if (!(reading || concealed || event.metaKey || event.ctrlKey)) return false
      event.preventDefault()
      void followWikilink(ctx, target, sourcePathOf(view.state)).catch((error: unknown) => ctx.logger('wikilink').warn(error))
      return true
    },
  })
}

export { linktextFor }

/** Completion after `[[`: the vault's files, inserted as the shortest link text that resolves to them. */
export function wikilinkCompletion(ctx: Context) {
  return (context: CompletionContext): CompletionResult | null => {
    const line = context.state.doc.lineAt(context.pos)
    const before = line.text.slice(0, context.pos - line.from)
    const match = /\[\[([^[\]|#\n]*)$/.exec(before)
    if (!match) return null
    const files = ctx.vault.files()
    const sourcePath = sourcePathOf(context.state)
    const options: Completion[] = files
      .filter((path) => path !== sourcePath)
      .map((path) => {
        const text = linktextFor(path, files)
        return {
          label: text,
          detail: dirname(path) || undefined,
          type: 'file',
          apply: (view, _completion, from, to) => {
            const closed = view.state.sliceDoc(to, to + 2) === ']]'
            const insert = closed ? text : `${text}]]`
            view.dispatch({ changes: { from, to, insert }, selection: { anchor: from + text.length + 2 }, userEvent: 'input.complete' })
          },
        }
      })
    return { from: context.pos - match[1]!.length, options, validFor: /^[^[\]|#\n]*$/ }
  }
}

/** The wikilink syntax for the Markdown editor. */
export function wikilinkSyntax(ctx: Context): MarkdownSyntax {
  return {
    id: 'obsidian.wikilink',
    parser: wikilinkParser,
    extensions: [preview, clickHandler(ctx)],
    completion: wikilinkCompletion(ctx),
  }
}
