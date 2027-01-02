// What one card knows about where it lives — the text handed to a model that
// is about to write, or answer a question about, a single card.
//
// Three parts, and the split is the whole design:
//
//   1. **The board, summarized** — `summarizeBoard`, unchanged: every card's
//      id, kind, coordinates and 50-character preview, plus groups and edges.
//      It is a map, not a reading: what it tells the model is which cards
//      exist and which one to reach for next.
//   2. **This card**, by id and position, because everything the model does
//      is relative to it.
//   3. **Its sources, in full** — a card wired *into* this one is the one
//      thing the user has already said belongs here, so it is the one thing
//      given without being asked for. A 50-character preview of the card
//      someone just dragged an arrow from is a preview of the whole task.
//
// A card nothing is wired into is about what lies around it: the nearest cards
// are given in its sources' place, up to a length.
//
// Everything else stays a preview. That is what keeps the cost of this text
// bounded by the board's *shape* rather than by everything ever written on it.
//
// Pure and I/O-free (Module Boundaries): a note card's text lives in another
// vault file, so the caller reads those and passes them in
// (`ui/cardContextNotes.ts`).

import type { Board, BoardNode, NodeId } from './fileFormat.ts'
import { fileShape, unfoldAllGroups } from './groupFold.ts'
import { nodesInsideGroup } from './groups.ts'
import { fileNodeKind } from './naming.ts'
import { summarizeBoard } from './summary.ts'

/** Backing-file path -> that file's text; and, under `pdfPageTextKey`, a
 * PDF page's text. */
export type CardContextNoteTexts = ReadonlyMap<string, string>

/** Where a PDF page's text is kept in `CardContextNoteTexts`. */
export function pdfPageTextKey(file: string, page: number): string {
  return `${file}#page=${page}`
}

export type CardContextOptions = Readonly<{
  board: Board
  /** The card the context is being built for. */
  nodeId: NodeId
  /** Vault path of the board, for the summary's heading. */
  path: string
  /**
   * Text for the note cards on the board. A source card needs the whole
   * file; every other card is only ever previewed, so a clipped copy is
   * enough. Missing entries are reported as unread rather than as empty.
   */
  noteTexts?: CardContextNoteTexts
}>

/**
 * Ids of the cards wired *into* `nodeId` — the sources whose text is given in
 * full. Incoming edges only: an arrow drawn from A to B says B is about A,
 * and the reverse direction is a card this one feeds, not one it comes from.
 */
export function cardSourceIds(board: Board, nodeId: NodeId): NodeId[] {
  const ids: NodeId[] = []
  for (const edge of board.edges) {
    if (edge.toNode !== nodeId) continue
    if (edge.fromNode === nodeId) continue
    if (ids.includes(edge.fromNode)) continue
    ids.push(edge.fromNode)
  }
  return ids
}

/**
 * The PDF pages among this card's sources — sheets of a spread wired into it
 * (domain/spread.ts), directly or inside a source group — whose text the
 * context gives in full, as it does a note's.
 */
export function cardSourcePdfPages(board: Board, nodeId: NodeId): Readonly<{ file: string; page: number }>[] {
  const pages: { file: string; page: number }[] = []
  for (const node of expandedSources(board, nodeId)) {
    if (node.type !== 'pdf-page') continue
    if (pages.some((p) => p.file === node.file && p.page === node.page)) {
      continue
    }
    pages.push({ file: node.file, page: node.page })
  }
  return pages
}

/**
 * Vault paths whose *whole* text this card's context needs: every note card
 * that is a source, plus every note card inside a source group.
 *
 * A group's cards are what it holds at any depth (`nodesInsideGroup`), so
 * they are resolved here rather than read off its member list.
 */
export function cardSourceNotePaths(board: Board, nodeId: NodeId): string[] {
  const paths: string[] = []
  for (const node of expandedSources(board, nodeId)) {
    if (node.type !== 'file') continue
    if (fileNodeKind(node.file) !== 'markdown') continue
    if (!paths.includes(node.file)) paths.push(node.file)
  }
  return paths
}

export function buildCardContext({ board, nodeId, path, noteTexts = new Map() }: CardContextOptions): string {
  const sections = [
    // Summarized the way the file has it: an open PDF spread is one PDF, not
    // a line per page (domain/spread.ts).
    summarizeBoard(fileShape(board), { path, previews: noteTexts, reading: 'those this card is about are in full below' }),
    thisCardSection(board, nodeId),
  ]
  const sources = sourcesSection(board, nodeId, noteTexts) ?? nearbySection(board, nodeId, noteTexts)
  if (sources) sections.push(sources)
  return sections.join('\n\n')
}

// ---- sections ------------------------------------------------------------

function thisCardSection(board: Board, nodeId: NodeId): string {
  const card = board.nodes.find((node) => node.id === nodeId)
  if (!card) return `this card: ${nodeId} (no longer on the board)`
  return [
    `this card: ${nodeId} at ${card.x},${card.y} ${card.w}×${card.h}`,
    "Everything you write is this card's content, and nothing else on the board changes.",
  ].join('\n')
}

function sourcesSection(board: Board, nodeId: NodeId, noteTexts: CardContextNoteTexts): string | null {
  const sources = cardSourceIds(board, nodeId)
    .map((id) => board.nodes.find((node) => node.id === id))
    .filter((node): node is BoardNode => node !== undefined)
  if (sources.length === 0) return null

  const lines = ['sources — the cards connected into this one, in full. This is what this card is about.']
  for (const source of sources) {
    if (source.type !== 'group') {
      lines.push('', ...cardBlock(source, noteTexts))
      continue
    }
    const members = cardsInsideGroup(board, source)
    const label = source.label ? ` "${source.label}"` : ''
    lines.push('', `--- ${source.id}${label} — a group of ${members.length} card(s), all of it below ---`)
    for (const member of members) lines.push('', ...cardBlock(member, noteTexts))
  }
  return lines.join('\n')
}

/** How many of the cards around a card are given in full, and how much text at most. */
const NEARBY_CARDS = 12
const NEARBY_CHARS = 12_000

/** The cards with text nearest a card that nothing is wired into, nearest first. */
function nearbyCards(board: Board, nodeId: NodeId): BoardNode[] {
  const card = board.nodes.find((node) => node.id === nodeId)
  if (!card || cardSourceIds(board, nodeId).length > 0) return []
  const gap = (node: BoardNode) =>
    Math.hypot(
      Math.max(0, node.x - card.x - card.w, card.x - node.x - node.w),
      Math.max(0, node.y - card.y - card.h, card.y - node.y - node.h),
    )
  return board.nodes
    .filter(
      (node) =>
        node.id !== nodeId &&
        (node.type === 'text' ? node.text.trim() !== '' : node.type === 'file' && fileNodeKind(node.file) === 'markdown'),
    )
    .map((node) => ({ node, gap: gap(node) }))
    .sort((a, b) => a.gap - b.gap)
    .slice(0, NEARBY_CARDS)
    .map(({ node }) => node)
}

/** Vault paths of the notes among them. */
export function nearbyNotePaths(board: Board, nodeId: NodeId): string[] {
  return nearbyCards(board, nodeId).flatMap((node) => (node.type === 'file' ? [node.file] : []))
}

function nearbySection(board: Board, nodeId: NodeId, noteTexts: CardContextNoteTexts): string | null {
  const lines: string[] = []
  let left = NEARBY_CHARS
  for (const card of nearbyCards(board, nodeId)) {
    const [heading, text] = cardBlock(card, noteTexts)
    lines.push('', heading!, text!.length > left ? `${text!.slice(0, left)}… (cut off here)` : text!)
    left -= text!.length
    if (left <= 0) break
  }
  return lines.length === 0
    ? null
    : ['the cards around it — nothing is connected into this card; these are the nearest, nearest first.', ...lines].join('\n')
}

/** One card as the model reads it: its id, then its text in full. */
function cardBlock(card: BoardNode, noteTexts: CardContextNoteTexts): string[] {
  return [`--- ${card.id} ---`, describeCardContent(card, noteTexts)]
}

/** What a card says, in full. */
function describeCardContent(card: BoardNode, noteTexts: CardContextNoteTexts): string {
  switch (card.type) {
    case 'text':
      return card.text.trim() === '' ? '(this card is empty)' : card.text
    case 'file': {
      if (fileNodeKind(card.file) !== 'markdown') {
        return `(this card holds the file ${card.file}, which has no text)`
      }
      const text = noteTexts.get(card.file)
      if (text === undefined) {
        return `(this card embeds the note ${card.file}, which could not be read)`
      }
      return text.trim() === '' ? `(this card embeds the note ${card.file}, which is empty)` : `note ${card.file}:\n${text}`
    }
    case 'link':
      return `(this card embeds the web page ${card.url})`
    case 'group':
      // A group nested in a source group: its own members are already in the
      // list, because what a group holds is held at any depth
      // (`nodesInsideGroup`).
      return `(a group${card.label ? ` "${card.label}"` : ''})`
    case 'pdf-page': {
      const text = noteTexts.get(pdfPageTextKey(card.file, card.page))
      if (text === undefined) {
        return `(this card is page ${card.page} of the PDF ${card.file})`
      }
      return text.trim() === ''
        ? `(this card is page ${card.page} of the PDF ${card.file}, which has no text)`
        : `page ${card.page} of the PDF ${card.file}:\n${text}`
    }
  }
}

/** A source's cards: the source itself, or a group's members in board order. */
function expandedSources(board: Board, nodeId: NodeId): BoardNode[] {
  const expanded: BoardNode[] = []
  for (const id of cardSourceIds(board, nodeId)) {
    const source = board.nodes.find((node) => node.id === id)
    if (!source) continue
    if (source.type === 'group') expanded.push(...cardsInsideGroup(board, source))
    else expanded.push(source)
  }
  return expanded
}

/** The cards a group holds, at any depth, in board order. */
function cardsInsideGroup(board: Board, group: BoardNode): BoardNode[] {
  // What a collapsed group put away is still what it holds.
  const open = unfoldAllGroups(board)
  const opened = open.nodes.find((node) => node.id === group.id) ?? group
  const memberIds = new Set(nodesInsideGroup(opened, open.nodes))
  return open.nodes.filter((node) => node.type !== 'group' && memberIds.has(node.id))
}
