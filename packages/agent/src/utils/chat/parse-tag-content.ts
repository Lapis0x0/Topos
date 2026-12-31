export type ParsedTagContent = { type: 'string' | 'think'; content: string }

const OPEN = '<think>'
const CLOSE = '</think>'

/**
 * An answer split at its `<think>` blocks, which some models write into the
 * answer itself. A block still being written runs to the end.
 */
export function parseTagContents(input: string): ParsedTagContent[] {
  const blocks: ParsedTagContent[] = []
  const push = (type: ParsedTagContent['type'], text: string) => blocks.push({ type, content: text.replace(/^\n|\n$/g, '') })
  let cursor = 0
  while (cursor < input.length) {
    const open = input.indexOf(OPEN, cursor)
    if (open < 0) {
      push('string', input.slice(cursor))
      break
    }
    if (open > cursor) push('string', input.slice(cursor, open))
    const start = open + OPEN.length
    const close = input.indexOf(CLOSE, start)
    push('think', input.slice(start, close < 0 ? undefined : close))
    cursor = close < 0 ? input.length : close + CLOSE.length
  }
  return blocks
}
