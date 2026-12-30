// A board as text: what the vault's index reads of it (host/index.ts), and
// what a search result or a backlink points into. A line per piece of text,
// card by card in the file's order; a card that shows a file is that file's
// path. The index's offsets and line numbers are in this text, on the host and
// on the client alike, so both make it here.
//
// Read off the JSON itself rather than off a parsed board (./fileFormat.ts):
// what a rename changes is written back with everything else as it was.

/** A piece of a board's text, and where it was read. */
export type BoardTextPart = Readonly<{
  nodeId: string
  /** Its place in the file's `nodes`. */
  index: number
  field: 'text' | 'file' | 'url' | 'label'
  value: string
  /** Where it starts in the text. */
  from: number
}>

export type BoardText = Readonly<{ text: string; parts: readonly BoardTextPart[] }>

const FIELDS = { text: 'text', file: 'file', link: 'url', group: 'label' } as const

type RawNode = Record<string, unknown>

/** The nodes of a board file's JSON; null when it is not a board. */
function nodesOf(root: unknown): readonly unknown[] | null {
  const nodes = typeof root === 'object' && root !== null ? (root as RawNode).nodes : undefined
  return Array.isArray(nodes) ? nodes : null
}

function parseJson(content: string): unknown {
  try {
    return JSON.parse(content)
  } catch {
    return null
  }
}

/** A board file's text; empty for a file that is not a board. */
export function boardText(content: string): BoardText {
  const parts: BoardTextPart[] = []
  let text = ''
  nodesOf(parseJson(content))?.forEach((entry, index) => {
    if (typeof entry !== 'object' || entry === null) return
    const node = entry as RawNode
    const field = Object.hasOwn(FIELDS, String(node.type)) ? FIELDS[node.type as keyof typeof FIELDS] : undefined
    const value = field && node[field]
    if (typeof node.id !== 'string' || typeof value !== 'string' || value === '') return
    if (text !== '') text += '\n'
    parts.push({ nodeId: node.id, index, field: field!, value, from: text.length })
    text += value
  })
  return { text, parts }
}

/** The card a line of the board's text (0-based) is on; null past its end. */
export function nodeAtLine({ text, parts }: BoardText, line: number): string | null {
  let at = 0
  for (let n = 0; n < line; n++) {
    at = text.indexOf('\n', at) + 1
    if (at === 0) return null
  }
  return parts.findLast((part) => part.from <= at)?.nodeId ?? null
}

/**
 * A board file with edits made to its text (offsets as `boardText` has
 * them), and nothing else about it changed.
 */
export function rewriteBoardText(content: string, edits: readonly Readonly<{ from: number; to: number; insert: string }>[]): string {
  const root = parseJson(content)
  const nodes = nodesOf(root)
  if (!nodes) return content
  const { parts } = boardText(content)
  const ordered = [...edits].sort((a, b) => b.from - a.from)
  for (const part of parts) {
    let value = part.value
    for (const { from, to, insert } of ordered) {
      if (from < part.from || to > part.from + part.value.length) continue
      value = value.slice(0, from - part.from) + insert + value.slice(to - part.from)
    }
    ;(nodes[part.index] as RawNode)[part.field] = value
  }
  return `${JSON.stringify(root, null, 2)}\n`
}
