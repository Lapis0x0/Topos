import type { SearchLine } from '../../shared/index.ts'

/** How much of a long line is kept before the first match. */
const LEAD = 40

/**
 * A line of Markdown as it reads: without the marks of headings, lists,
 * quotes and emphasis, and with links as the text they show. Matches move
 * along; one in a part that is not shown marks the link's text instead, and a
 * mark that was itself searched for stays.
 */
export function readable({ line, text, ranges }: SearchLine): SearchLine {
  const matched = (from: number, to: number) => ranges.some(([a, b]) => a < to && b > from)
  const hidden = new Uint8Array(text.length)
  const extra: [number, number][] = []
  const hide = (from: number, to: number, shown?: [number, number]) => {
    if (matched(from, to)) {
      if (!shown) return
      extra.push(shown)
    }
    hidden.fill(1, from, to)
  }
  const lead = /^\s*(?:>\s?)*(?:#{1,6}\s+|(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?)?/.exec(text)![0].length
  hide(0, lead)
  for (const match of text.matchAll(/!?\[\[([^[\]|]*)(?:\|([^[\]]*))?\]\]/g)) {
    const from = match.index
    const end = from + match[0].length
    const target = text.indexOf('[[', from) + 2
    hide(from, target)
    if (match[2]) hide(target, end - 2 - match[2].length, [end - 2 - match[2].length, end - 2])
    hide(end - 2, end)
  }
  for (const match of text.matchAll(/(?<!!)\[([^[\]]+)\]\(([^()]*)\)/g)) {
    const from = match.index
    const shown: [number, number] = [from + 1, from + 1 + match[1]!.length]
    hide(from, from + 1)
    hide(shown[1], from + match[0].length, shown)
  }
  for (const match of text.matchAll(/(\*\*|__|~~|==|`)(?=\S)(.+?)(?<=\S)\1/g)) {
    const size = match[1]!.length
    hide(match.index, match.index + size)
    hide(match.index + match[0].length - size, match.index + match[0].length)
  }
  // where each position goes once the hidden characters are gone
  const place = new Uint32Array(text.length + 1)
  let out = ''
  for (let i = 0; i < text.length; i++) {
    place[i] = out.length
    if (!hidden[i]) out += text[i]
  }
  place[text.length] = out.length
  const moved = [...ranges, ...extra]
    .map(([from, to]): [number, number] => [place[from]!, place[to]!])
    .filter(([from, to]) => to > from)
    .sort((a, b) => a[0] - b[0])
  return { line, text: out, ranges: moved }
}

/**
 * One line of text with its matches highlighted, trimmed to start near the
 * first match: what search results and backlinks show under a note's row.
 * Clicking it opens the note at that line.
 */
export function Snippet({ line: source, onOpen }: { line: SearchLine; onOpen: (newTab: boolean, element: Element) => void }) {
  const line = readable(source)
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
