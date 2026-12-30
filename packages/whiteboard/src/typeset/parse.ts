// Markdown to the typesetter's model (./model.ts), as the app's own renderer
// reads it (vendor/markdown-editor's render/renderHtml.ts, with the syntax of
// @topos/markdown-obsidian): CommonMark and GFM by micromark, then Obsidian's
// own syntax on top, which CommonMark reads as plain text, so it is found in
// the text it leaves:
//
//   [[note]], [[note|alias]]   a link, shown by its alias or its name
//   ![[file]]                  an embed: a block of its own when alone
//   ==text==                   a highlight, which may span other styles
//   #tag                       a tag
//   > [!type] title            a callout
//
// HTML is shown as it is written. Front matter is dropped: a card shows a
// note's body.

import { calloutTitle, parseCallout } from '@topos/markdown-editor/callout'
import { fromMarkdown } from 'mdast-util-from-markdown'
import { gfmFromMarkdown } from 'mdast-util-gfm'
import { cjkFriendlyExtension } from 'micromark-extension-cjk-friendly'
import { gfmStrikethroughCjkFriendly } from 'micromark-extension-cjk-friendly-gfm-strikethrough'
import { gfm } from 'micromark-extension-gfm'

import { decodedUrl, imageOf } from './images.ts'
import { mathOut, withMath } from './math.ts'
import { BOLD, type Block, CODE, HIGHLIGHT, ITALIC, type Inline, LINK, type ListItem, STRIKE, type Section, TAG } from './model.ts'

// The syntax tree's node types, named from the parser's own result rather
// than imported from `mdast`, a types-only package the module does not ship.
type Root = ReturnType<typeof fromMarkdown>
type RootContent = Root['children'][number]
type Paragraph = Extract<RootContent, { type: 'paragraph' }>
type PhrasingContent = Paragraph['children'][number]
type MdList = Extract<RootContent, { type: 'list' }>
type MdListItem = MdList['children'][number]
type TableRow = Extract<RootContent, { type: 'table' }>['children'][number]
/** Any block: a list item's and a quote's children are among the root's. */
type Flow = RootContent

const FENCE = /^(?:[ \t]*>)*[ \t]*(```|~~~)/

/** A block's id at the end of its last line (`text ^id`). */
const BLOCK_ID = /[ \t]\^[A-Za-z0-9-]+[ \t]*$/

/**
 * Lines on their way to the parser, each with the line of the markdown it
 * came from: the steps below add lines and take some away, and a block the
 * parser finds is placed by the line it starts on in what it was given.
 */
type Lines = Readonly<{ lines: string[]; origin: number[] }>

/** Takes off each block's id: it is not shown. Outside code, where such a
 * line is only text. */
function withoutBlockIds({ lines, origin }: Lines): Lines {
  let fence: string | null = null
  const out = lines.map((line, i) => {
    const opened = FENCE.exec(line)
    if (opened) {
      fence = fence === null ? opened[1] : fence === opened[1] ? null : fence
      return line
    }
    if (fence !== null) return line
    const next = lines[i + 1]
    const endsBlock = next === undefined || /^(?:[ \t]*>)*[ \t]*$/.test(next)
    return endsBlock ? line.replace(BLOCK_ID, '') : line
  })
  return { lines: out, origin }
}

/** As the editor has it (its `frontmatterRange`): the line after the fence
 * has to open YAML. */
const FRONTMATTER = /^---[ \t]*\r?\n(?=---|[ \t]*[^\s:-])[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/

export function stripFrontmatter(markdown: string): string {
  if (!markdown.startsWith('---')) return markdown
  const match = FRONTMATTER.exec(markdown)
  return match ? markdown.slice(match[0].length) : markdown
}

/** A card's blocks; each of the document's own knows the line of
 * `markdown` it starts on (model.ts's `Section`). */
export function parseCard(markdown: string): Section[] {
  const body = stripFrontmatter(markdown)
  const skipped = lineCount(markdown) - lineCount(body)
  const math = mathOut(body)
  const source = withoutBlockIds({
    lines: math.text.split('\n'),
    origin: linesLeft(body, math.cut).map((line) => line + skipped),
  })
  const tree = fromMarkdown(source.lines.join('\n'), PARSER)
  return withMath(sectionsOf(tree.children, source.origin), math.formulas)
}

const lineCount = (text: string): number => text.split('\n').length

/** For each line of `text` with the `cut` spans taken out, the line of
 * `text` it starts as: a span over lines takes its line breaks with it. */
function linesLeft(text: string, cut: readonly (readonly [number, number])[]): number[] {
  const out = [0]
  let line = 0
  let span = 0
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] !== '\n') continue
    line += 1
    while (span < cut.length && cut[span][1] <= i) span += 1
    if (span < cut.length && cut[span][0] <= i) continue
    out.push(line)
  }
  return out
}

/** The parser's extensions, made once: they describe syntax and hold no
 * state, and combining them anew for every card is a good part of its
 * parse. */
const PARSER = {
  // marks beside Chinese as the editor reads them (its flanking.ts), and two tildes only
  extensions: [gfm({ singleTilde: false }), cjkFriendlyExtension(), gfmStrikethroughCjkFriendly({ singleTilde: false })],
  mdastExtensions: [gfmFromMarkdown()],
}

/** Blocks as sections; given where the parsed lines came from (`origin`),
 * the document's own, each with the line it starts on. */
function sectionsOf(nodes: readonly Flow[], origin: readonly number[] | null = null): Section[] {
  const out: Section[] = []
  for (let i = 0; i < nodes.length; i += 1) {
    const block = blockOf(nodes[i])
    if (!block) continue
    const start = nodes[i].position?.start.line
    const blankAfter = blankBetween(nodes[i], nodes[i + 1])
    const line = origin && start !== undefined ? origin[start - 1] : undefined
    out.push(line === undefined ? { block, blankAfter } : { block, blankAfter, line })
  }
  return out
}

type Positioned = Readonly<{ position?: Flow['position'] }>

/** How many blank lines are written between a node and the next. */
function blankBetween(node: Positioned, next: Positioned | undefined): number {
  const end = node.position?.end.line
  const start = next?.position?.start.line
  return end !== undefined && start !== undefined ? Math.max(0, start - end - 1) : 0
}

function blockOf(node: Flow): Block | null {
  switch (node.type) {
    case 'paragraph': {
      const embed = soleEmbed(node.children)
      if (embed !== null) return { kind: 'embed', target: embed }
      return { kind: 'paragraph', inlines: inlinesOf(node.children) }
    }
    case 'heading':
      return {
        kind: 'heading',
        depth: node.depth,
        inlines: inlinesOf(node.children),
      }
    case 'list':
      return {
        kind: 'list',
        ordered: node.ordered === true,
        start: node.start ?? 1,
        items: node.children.map((item, i) => itemOf(item, blankBetween(item, node.children[i + 1]))),
      }
    case 'blockquote':
      return (
        calloutOf(node.children) ?? {
          kind: 'quote',
          children: sectionsOf(node.children),
        }
      )
    case 'code':
      // Code by indentation is shown as the lines it is written in.
      return node.position && node.lang == null && isIndented(node)
        ? {
            kind: 'source',
            text: node.value.replace(/^/gm, '    '),
          }
        : { kind: 'code', text: node.value }
    case 'table': {
      const [head, ...rows] = node.children
      return {
        kind: 'table',
        header: head ? cellsOf(head) : [],
        rows: rows.map(cellsOf),
        align: (node.align ?? []).map((a) => a ?? null),
      }
    }
    case 'thematicBreak':
      return { kind: 'rule' }
    case 'html':
      return { kind: 'source', text: node.value }
    default:
      // Definitions, footnote definitions, YAML: nothing a card shows.
      return null
  }
}

type Code = Extract<Flow, { type: 'code' }>

/** Whether a code block is one by its indentation: a fenced one has two lines more than its text. */
function isIndented(node: Code): boolean {
  const { start, end } = node.position!
  return end.line - start.line + 1 === node.value.split('\n').length
}

const EMPTY_TASK = /^\[([ xX])\]\s*$/

function itemOf(item: MdListItem, blankAfter: number): ListItem {
  // `- [ ]` with nothing after it: GFM reads the box as text, the app
  // draws an empty task.
  const [first, ...rest] = item.children
  const lead = first?.type === 'paragraph' && first.children.length === 1 ? first.children[0] : null
  const empty = item.checked == null && lead?.type === 'text' ? EMPTY_TASK.exec(lead.value) : null
  if (empty) {
    return { checked: empty[1] !== ' ', children: sectionsOf(rest), blankAfter }
  }
  return {
    checked: typeof item.checked === 'boolean' ? item.checked : null,
    children: sectionsOf(item.children),
    blankAfter,
  }
}

function cellsOf(row: TableRow): Inline[][] {
  return row.children.map((cell) => inlinesOf(cell.children))
}

/** A quote whose first line is `[!type] title`: a callout. */
function calloutOf(quoted: readonly Flow[]): Block | null {
  const [first, ...rest] = quoted
  if (first?.type !== 'paragraph') return null
  const lead = first.children[0]
  if (lead?.type !== 'text' || !lead.value.startsWith('[!')) return null
  // The title is the first line alone; what follows it in the paragraph is
  // the callout's first paragraph of content.
  const titleNodes: PhrasingContent[] = []
  const bodyNodes: PhrasingContent[] = []
  let inTitle = true
  for (const child of first.children) {
    if (!inTitle) {
      bodyNodes.push(child)
    } else if (child.type === 'break') {
      inTitle = false
    } else if (child.type === 'text' && child.value.includes('\n')) {
      const newline = child.value.indexOf('\n')
      titleNodes.push({ ...child, value: child.value.slice(0, newline) })
      const after = child.value.slice(newline + 1)
      if (after !== '') bodyNodes.push({ ...child, value: after })
      inTitle = false
    } else {
      titleNodes.push(child)
    }
  }
  const callout = parseCallout(titleNodes.map(plainText).join(''))
  if (!callout) return null
  // Folded (`[!type]-`): only its title shows.
  const folded = callout.suffix === '-'
  const children: Section[] = folded ? [] : sectionsOf(rest)
  if (bodyNodes.length > 0 && !folded) {
    children.unshift({
      block: { kind: 'paragraph', inlines: inlinesOf(bodyNodes) },
      blankAfter: blankBetween(first, rest[0]),
    })
  }
  return {
    kind: 'callout',
    type: callout.type,
    title: [{ text: calloutTitle(callout), flags: 0 }],
    fold: callout.suffix,
    children,
  }
}

/** The text of an inline node, its marks dropped. */
function plainText(node: PhrasingContent): string {
  if ('children' in node) return node.children.map(plainText).join('')
  return 'value' in node ? node.value : ''
}

const SOLE_EMBED = /^!\[\[([^\]\n]+)\]\]$/

function soleEmbed(children: readonly PhrasingContent[]): string | null {
  if (children.length !== 1) return null
  const only = children[0]
  if (only.type !== 'text') return null
  const match = SOLE_EMBED.exec(only.value.trim())
  // An image is set in its line, as the host sets it (`imageOf`).
  return match && !imageOf(match[1]) ? match[1] : null
}

/** What an image stands for in a run of text: one object, as the DOM's
 * `<img>` is one. */
export const IMAGE_TEXT = '\uFFFC'

/** A highlight is a toggle in the text, not a node: it can open in one run
 * and close in another (`==a **b** c==`). */
type InlineState = { highlight: boolean }

export function inlinesOf(nodes: readonly PhrasingContent[]): Inline[] {
  const out: Inline[] = []
  const state: InlineState = { highlight: false }
  for (const node of nodes) walk(node, 0, out, state)
  return merge(out)
}

function walk(node: PhrasingContent, flags: number, out: Inline[], state: InlineState): void {
  switch (node.type) {
    case 'text':
      obsidianText(node.value, flags, out, state)
      return
    case 'emphasis':
      for (const child of node.children) walk(child, flags | ITALIC, out, state)
      return
    case 'strong':
      for (const child of node.children) walk(child, flags | BOLD, out, state)
      return
    case 'delete':
      for (const child of node.children) walk(child, flags | STRIKE, out, state)
      return
    case 'inlineCode':
      push(out, node.value, flags | CODE, state)
      return
    case 'link':
    case 'linkReference':
      for (const child of node.children) walk(child, flags | LINK, out, state)
      return
    case 'image': {
      const image = imageOf(decodedUrl(node.url))
      if (image) out.push({ text: IMAGE_TEXT, flags, image })
      else if (node.alt) push(out, node.alt, flags | LINK, state)
      return
    }
    case 'imageReference':
      if (node.alt) push(out, node.alt, flags | LINK, state)
      return
    case 'break':
      out.push({ text: '\n', flags: 0 })
      return
    case 'html':
      // A comment in a line shows nothing; one that is a block is its source.
      if (node.value.startsWith('<!--')) return
      push(out, node.value, flags, state)
      return
    case 'footnoteReference':
      push(out, `[${node.identifier}]`, flags | LINK, state)
      return
    default:
      // Nothing else a paragraph holds draws as text.
      return
  }
}

/** What CommonMark left as text that Obsidian does not: wikilinks and
 * embeds, highlight marks, tags. Newlines in text are soft breaks, which
 * Obsidian shows as line breaks. */
const OBSIDIAN =
  /(!?)\[\[([^\]\n]+?)\]\]|==|(^|[\s([{（「『【，。、；：！？,.;:!?])#([^\s#,.;:!?'"()[\]{}，。、；：！？（）「」『』【】“”‘’<>`*~=]+)|\n/gu

/** What a wikilink shows: its alias, or its target's name (core's
 * `linkDisplayName`). */
export function linkText(target: string): string {
  const bar = target.indexOf('|')
  if (bar !== -1) return target.slice(bar + 1)
  return target.slice(target.lastIndexOf('/') + 1).replace(/\.md$/i, '')
}

/** A tag needs one character that is not a digit: `#123` is text. */
const TAG_HAS_NAME = /\D/

function obsidianText(value: string, flags: number, out: Inline[], state: InlineState): void {
  let at = 0
  OBSIDIAN.lastIndex = 0
  for (let match = OBSIDIAN.exec(value); match !== null; match = OBSIDIAN.exec(value)) {
    const index = match.index
    const token = match[0]
    if (token === '==') {
      push(out, value.slice(at, index), flags, state)
      state.highlight = !state.highlight
      at = index + 2
      continue
    }
    if (token === '\n') {
      push(out, value.slice(at, index), flags, state)
      out.push({ text: '\n', flags: 0 })
      at = index + 1
      continue
    }
    if (match[2] !== undefined) {
      push(out, value.slice(at, index), flags, state)
      const target = match[2]
      const image = match[1] === '!' ? imageOf(target) : null
      if (image) {
        out.push({ text: IMAGE_TEXT, flags, image })
        at = index + token.length
        continue
      }
      push(out, linkText(target), flags | LINK, state)
      at = index + token.length
      continue
    }
    // A tag: what preceded the `#` stays text.
    if (!TAG_HAS_NAME.test(match[4] ?? '')) continue
    const lead = match[3] ?? ''
    push(out, value.slice(at, index + lead.length), flags, state)
    push(out, `#${match[4]}`, flags | TAG, state)
    at = index + token.length
  }
  push(out, value.slice(at), flags, state)
}

function push(out: Inline[], text: string, flags: number, state: InlineState): void {
  if (text === '') return
  out.push({ text, flags: state.highlight ? flags | HIGHLIGHT : flags })
}

/** Adjacent runs set alike, joined: fewer pieces to measure and draw. */
function merge(runs: readonly Inline[]): Inline[] {
  const out: Inline[] = []
  for (const run of runs) {
    const last = out[out.length - 1]
    if (
      last &&
      !last.image &&
      !run.image &&
      !last.math &&
      !run.math &&
      last.flags === run.flags &&
      last.text !== '\n' &&
      run.text !== '\n' &&
      (run.flags & (CODE | TAG)) === 0
    ) {
      out[out.length - 1] = { text: last.text + run.text, flags: run.flags }
    } else {
      out.push(run)
    }
  }
  return out
}
