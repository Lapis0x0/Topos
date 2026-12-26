import type { SearchLine } from '../../shared/index.ts'

/** How much of a long line is kept before the first match. */
const LEAD = 40

export interface SnippetPart {
  text: string
  mark: boolean
}

/**
 * The parts of a line as it reads: a marked link loses the brackets around it
 * and shows its alias if it has one, and so do the other links on the line.
 */
export function withoutBrackets(parts: readonly SnippetPart[]): SnippetPart[] {
  const out = parts.map((part) => ({ ...part }))
  out.forEach((part, i) => {
    if (!part.mark) return
    const before = out[i - 1]
    const after = out[i + 1]
    const close = after && /^(?:#[^\]|]*)?(?:\|([^\]]*))?\]\]/.exec(after.text)
    if (!before || !/!?\[\[$/.test(before.text) || !close) return
    before.text = before.text.replace(/!?\[\[$/, '')
    after.text = after.text.slice(close[0].length)
    if (close[1]) part.text = close[1]
  })
  for (const part of out) {
    if (!part.mark)
      part.text = part.text.replace(/!?\[\[([^\]|]*)(?:\|([^\]]*))?\]\]/g, (_, target: string, alias?: string) => alias || target)
  }
  return out.filter((part) => part.text !== '')
}

/**
 * One line of text with its matches highlighted, trimmed to start near the
 * first match: what search results and backlinks show under a note's row.
 * Clicking it opens the note at that line.
 */
export function Snippet({
  line,
  plainLinks = false,
  onOpen,
}: {
  line: SearchLine
  /** Show `[[links]]` as the text they read as, without their brackets. */
  plainLinks?: boolean
  onOpen: (newTab: boolean, element: Element) => void
}) {
  const first = line.ranges[0]?.[0] ?? 0
  const offset = first > LEAD ? first - LEAD + line.text.slice(first - LEAD, first).search(/\s|$/) : 0
  let parts: SnippetPart[] = []
  let at = offset
  for (const [from, to] of line.ranges) {
    if (to <= at) continue
    const start = Math.max(from, at)
    if (start > at) parts.push({ text: line.text.slice(at, start), mark: false })
    parts.push({ text: line.text.slice(start, to), mark: true })
    at = to
  }
  parts.push({ text: line.text.slice(at), mark: false })
  if (plainLinks) parts = withoutBrackets(parts)
  return (
    <button
      type="button"
      className="topos-snippet"
      data-line={line.line}
      onClick={(event) => onOpen(event.metaKey || event.ctrlKey, event.currentTarget)}
    >
      <span className="topos-snippet-text">
        {offset > 0 && '…'}
        {parts.map((part, i) => (part.mark ? <mark key={i}>{part.text}</mark> : <span key={i}>{part.text}</span>))}
      </span>
    </button>
  )
}
