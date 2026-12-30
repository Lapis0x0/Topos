import { syntaxTree } from '@codemirror/language'
import { RangeSetBuilder, type EditorState } from '@codemirror/state'
import { Decoration, EditorView, ViewPlugin, type DecorationSet, type ViewUpdate, type WidgetType } from '@codemirror/view'
import type { Completion, CompletionContext, CompletionResult } from '@codemirror/autocomplete'
import type { Context } from '@topos/cordis'
import {
  ADDRESSES_MIME,
  dirname,
  extname,
  linkDisplayName,
  linktextFor,
  locateSubpath,
  normalizeVaultPath,
  splitLinktext,
} from '@topos/core/client'
import { editorConfigOf, propertyText } from '@topos/markdown-editor'
import type { MarkdownSyntax } from '@topos/markdown/client'
import { wikilinkParser } from '../shared/wikilink-parser.ts'
import { EmbedWidget } from './embed.ts'
import { missingLink } from './missing.ts'

export { wikilinkParser }

/** One wikilink (or embed) found in the syntax tree. */
export interface WikilinkNode {
  from: number
  to: number
  /** `![[…]]` rather than `[[…]]`. */
  embed: boolean
  target: string
  targetFrom: number
  targetTo: number
  /** Start of the alias text, or -1 without an alias. */
  aliasFrom: number
  /** The alias text, or '' without one. */
  alias: string
}

/** Every wikilink between `from` and `to`. */
export function findWikilinks(state: EditorState, from = 0, to = state.doc.length): WikilinkNode[] {
  const found: WikilinkNode[] = []
  syntaxTree(state).iterate({
    from,
    to,
    enter(node) {
      if (node.name !== 'WikiLink' && node.name !== 'WikiEmbed') return
      const target = node.node.getChild('WikiLinkTarget')
      const alias = node.node.getChild('WikiLinkAlias')
      if (!target) return false
      found.push({
        from: node.from,
        to: node.to,
        embed: node.name === 'WikiEmbed',
        target: state.sliceDoc(target.from, target.to),
        targetFrom: target.from,
        targetTo: target.to,
        aliasFrom: alias ? alias.from : -1,
        alias: alias ? state.sliceDoc(alias.from, alias.to) : '',
      })
      return false
    },
  })
  return found
}

const linkMark = (target: string, missing?: string) =>
  Decoration.mark({
    class: missing === undefined ? 'topos-wikilink' : 'topos-wikilink topos-wikilink-new',
    attributes: { 'data-wikilink': target, ...(missing === undefined ? {} : { title: missing }) },
  })
const hidden = Decoration.replace({})

/**
 * The live-preview decorations: every wikilink is styled as a link; one that
 * the selection does not touch hides its brackets (and its target when it has
 * an alias), like Obsidian. An embed the selection does not touch is replaced
 * by `embed`'s widget, when given. Source mode shows the source everywhere.
 */
export function wikilinkDecorations(
  state: EditorState,
  ranges: readonly { from: number; to: number }[],
  embed?: (link: WikilinkNode) => WidgetType,
  /** What to say of a link to a note that does not exist; undefined for one that does. */
  missing?: (target: string) => string | undefined,
): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>()
  const reveal = editorConfigOf(state).mode === 'source'
  const selection = state.selection.ranges
  for (const range of ranges) {
    for (const link of findWikilinks(state, range.from, range.to)) {
      const editing = reveal || selection.some((s) => s.from <= link.to && s.to >= link.from)
      if (editing) {
        builder.add(link.from, link.to, linkMark(link.target, missing?.(link.target)))
        continue
      }
      if (link.embed) {
        builder.add(link.from, link.to, embed ? Decoration.replace({ widget: embed(link) }) : linkMark(link.target))
        continue
      }
      const shownFrom = link.aliasFrom >= 0 ? link.aliasFrom : link.targetFrom
      const shownTo = link.to - 2
      builder.add(link.from, shownFrom, hidden)
      if (shownTo > shownFrom) builder.add(shownFrom, shownTo, linkMark(link.target, missing?.(link.target)))
      builder.add(shownTo, link.to, hidden)
    }
  }
  return builder.finish()
}

function preview(ctx: Context) {
  const embed = (link: WikilinkNode) => new EmbedWidget(ctx, link.target, link.alias, sourcePathOf)
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet
      private files = ctx.vault.entries.getSnapshot()
      private stop: () => void

      constructor(view: EditorView) {
        this.decorations = this.draw(view)
        // a note created or deleted changes what the links to it look like
        this.stop = ctx.vault.entries.subscribe(() => view.dispatch({}))
      }

      destroy() {
        this.stop()
      }

      private draw({ state, visibleRanges }: EditorView) {
        return wikilinkDecorations(state, visibleRanges, embed, (target) => missingLink(ctx, target, sourcePathOf(state)))
      }

      update(update: ViewUpdate) {
        const files = ctx.vault.entries.getSnapshot()
        const listed = files !== this.files
        this.files = files
        if (
          listed ||
          update.docChanged ||
          update.viewportChanged ||
          update.selectionSet ||
          syntaxTree(update.startState) !== syntaxTree(update.state) ||
          editorConfigOf(update.startState).mode !== editorConfigOf(update.state).mode
        ) {
          this.decorations = this.draw(update.view)
        }
      }
    },
    { decorations: (plugin) => plugin.decorations },
  )
}

/** The vault path of the editor's document (`docPath` is the vault path with a leading slash). */
export function sourcePathOf(state: EditorState): string {
  return (editorConfigOf(state).docPath ?? '/').replace(/^\/+/, '')
}

/**
 * Follow a wikilink: open the file it resolves to, at the heading or block it
 * names; when nothing matches, create the note at the vault root and open it,
 * as Obsidian does.
 */
export async function followWikilink(ctx: Context, target: string, sourcePath: string): Promise<void> {
  const resolved = await ctx.links.resolve(target, sourcePath)
  if (resolved) {
    const meta = resolved.subpath ? await ctx.remote.service('metadata').get(resolved.path) : null
    const section = meta ? locateSubpath(meta, resolved.subpath) : null
    ctx.workspace.open(resolved.path, { reveal: section ? { line: section.line } : { focus: true } })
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
  ctx.workspace.open(path, { reveal: { focus: true } })
}

function clickHandler(ctx: Context) {
  return EditorView.domEventHandlers({
    // a file dragged from the tree becomes a link to it where it is let go
    dragover(event) {
      if (!event.dataTransfer?.types.includes(ADDRESSES_MIME)) return false
      event.preventDefault()
      event.dataTransfer.dropEffect = 'move'
      return false
    },
    drop(event, view) {
      const data = event.dataTransfer?.getData(ADDRESSES_MIME)
      if (!data || view.state.readOnly) return false
      event.preventDefault()
      const files = ctx.vault.files()
      const links = (JSON.parse(data) as string[])
        .filter((address) => files.includes(address))
        .map((path) => `[[${linktextFor(path, files)}]]`)
      const at = view.posAtCoords({ x: event.clientX, y: event.clientY }) ?? view.state.selection.main.head
      if (links.length === 0) return true
      const insert = links.join(' ')
      view.dispatch({ changes: { from: at, insert }, selection: { anchor: at + insert.length }, userEvent: 'input.drop' })
      view.focus()
      return true
    },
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

/** `[[target|alias]]` as the whole of a property's value or list item: a link there too. */
const propertyLink = (ctx: Context) => (text: string, view: EditorView) => {
  const match = /^\[\[([^[\]|]+)(?:\|([^[\]]+))?\]\]$/.exec(text)
  if (!match) return null
  const target = match[1]!
  const missing = missingLink(ctx, target, sourcePathOf(view.state))
  const link = document.createElement('span')
  link.className = missing === undefined ? 'topos-wikilink' : 'topos-wikilink topos-wikilink-new'
  link.dataset.wikilink = target
  if (missing !== undefined) link.title = missing
  link.textContent = match[2] ?? linkDisplayName(target)
  link.addEventListener('mousedown', (event) => {
    if (event.button !== 0) return
    event.preventDefault()
    event.stopPropagation()
    void followWikilink(ctx, target, sourcePathOf(view.state)).catch((error: unknown) => ctx.logger('wikilink').warn(error))
  })
  return link
}

export { linktextFor }

/** Accept a completion inside `[[`: write the link's text and leave the caret after its brackets. */
const finishLink =
  (text: string): Exclude<Completion['apply'], string | undefined> =>
  (view, _completion, from, to) => {
    const closed = view.state.sliceDoc(to, to + 2) === ']]'
    const insert = closed ? text : `${text}]]`
    view.dispatch({ changes: { from, to, insert }, selection: { anchor: from + text.length + 2 }, userEvent: 'input.complete' })
  }

/** Completion after `[[note#`: the note's headings, or this note's own after `[[#`. */
async function headingCompletion(
  ctx: Context,
  context: CompletionContext,
  target: string,
  typed: string,
  sourcePath: string,
): Promise<CompletionResult | null> {
  const path = target.trim() === '' ? sourcePath : (await ctx.links.resolve(target, sourcePath))?.path
  const meta = path === undefined ? null : await ctx.remote.service('metadata').get(path)
  if (!meta || context.aborted) return null
  return {
    from: context.pos - typed.length,
    options: meta.headings.map(({ text, level }, i) => ({
      label: text,
      detail: `H${level}`,
      // in the order they are written
      boost: -i,
      // these would end the link or start another part of it
      apply: finishLink(text.replace(/[#|^[\]]+/g, ' ').trim()),
    })),
    validFor: /^[^[\]|#^\n]*$/,
  }
}

/** Completion after `[[`: the vault's files and their aliases, inserted as the shortest link text that resolves to them. */
export function wikilinkCompletion(ctx: Context) {
  return async (context: CompletionContext): Promise<CompletionResult | null> => {
    const line = context.state.doc.lineAt(context.pos)
    const before = line.text.slice(0, context.pos - line.from)
    const sourcePath = sourcePathOf(context.state)
    const heading = /\[\[([^[\]|#\n]*)#([^[\]|#^\n]*)$/.exec(before)
    if (heading) return headingCompletion(ctx, context, heading[1]!, heading[2]!, sourcePath)
    const match = /\[\[([^[\]|#\n]*)$/.exec(before)
    if (!match) return null
    const files = ctx.vault.files()
    const named = await ctx.remote
      .service('metadata')
      .aliases()
      // the files can be offered without them
      .catch(() => [])
    if (context.aborted) return null
    const options: Completion[] = files
      .filter((path) => path !== sourcePath)
      .map((path) => {
        const text = linktextFor(path, files)
        return {
          label: text,
          detail: dirname(path) || undefined,
          type: 'file',
          apply: finishLink(text),
        }
      })
    for (const { path, aliases } of named) {
      if (path === sourcePath) continue
      const text = linktextFor(path, files)
      for (const alias of aliases) options.push({ label: alias, detail: text, type: 'file', apply: finishLink(`${text}|${alias}`) })
    }
    return { from: context.pos - match[1]!.length, options, validFor: /^[^[\]|#\n]*$/ }
  }
}

/** The wikilink syntax for the Markdown editor. */
export function wikilinkSyntax(ctx: Context): MarkdownSyntax {
  return {
    id: 'obsidian.wikilink',
    parser: wikilinkParser,
    extensions: [preview(ctx), clickHandler(ctx), propertyText.of(propertyLink(ctx))],
    completion: wikilinkCompletion(ctx),
    render: {
      WikiLink: (node, h) => {
        const target = node.getChild('WikiLinkTarget')
        const alias = node.getChild('WikiLinkAlias')
        const link = target ? h.text(target) : ''
        const shown = alias ? h.text(alias) : linkDisplayName(link)
        return `<a class="topos-wikilink" data-wikilink="${h.escape(link)}">${h.escape(shown)}</a>`
      },
      WikiEmbed: (node, h) => {
        const target = node.getChild('WikiLinkTarget')
        const alias = node.getChild('WikiLinkAlias')
        return `<span class="topos-embed" data-embed="${h.escape(target ? h.text(target) : '')}" data-alias="${h.escape(alias ? h.text(alias) : '')}"></span>`
      },
    },
  }
}
