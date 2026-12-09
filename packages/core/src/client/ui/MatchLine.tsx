import type { SearchLine } from '../../shared/index.ts'

/** How much of a long line is kept before the first match. */
const LEAD = 40

/** One line of text with its matches highlighted, trimmed to start near the first match. */
export function MatchLine({ line }: { line: SearchLine }) {
  const first = line.ranges[0]?.[0] ?? 0
  const offset = first > LEAD ? first - LEAD + line.text.slice(first - LEAD, first).search(/\s|$/) : 0
  const parts: { text: string; mark: boolean }[] = []
  let at = offset
  for (const [from, to] of line.ranges) {
    if (to <= at) continue
    const start = Math.max(from, at)
    if (start > at) parts.push({ text: line.text.slice(at, start), mark: false })
    parts.push({ text: line.text.slice(start, to), mark: true })
    at = to
  }
  parts.push({ text: line.text.slice(at), mark: false })
  return (
    <span className="topos-match-line">
      {offset > 0 && '…'}
      {parts.map((part, i) => (part.mark ? <mark key={i}>{part.text}</mark> : <span key={i}>{part.text}</span>))}
    </span>
  )
}
