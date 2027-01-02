/** A rectangle of a selection's surface, in the coordinates of a CodeMirror layer. */
export interface Rect {
  left: number
  top: number
  width: number
  height: number
}

/** The outline around a surface: where it is, and its shape as an SVG path. */
export interface Outline extends Rect {
  path: string
}

interface Band {
  left: number
  right: number
  top: number
  bottom: number
  lineHeight: number
}

const OUTER_RADIUS = 8
const INNER_RADIUS = 4
/** Edges closer than this are one. */
export const EDGE = 1

/** One rectangle for each line on screen, from those the browser gives for each run of text. */
export function mergeLines(rects: Iterable<Rect>): Rect[] {
  const lines: Rect[] = []
  for (const rect of [...rects].filter(({ width, height }) => width > 0 && height > 0).sort((a, b) => a.top - b.top || a.left - b.left)) {
    const line = lines.at(-1)
    // runs of other sizes, such as code, sit a little lower or higher in the same line
    if (line && rect.top + rect.height / 2 < line.top + line.height) {
      const right = Math.max(line.left + line.width, rect.left + rect.width)
      const bottom = Math.max(line.top + line.height, rect.top + rect.height)
      line.left = Math.min(line.left, rect.left)
      line.top = Math.min(line.top, rect.top)
      line.width = right - line.left
      line.height = bottom - line.top
    } else lines.push({ left: rect.left, top: rect.top, width: rect.width, height: rect.height })
  }
  return lines
}

/** From the top of the first to the bottom of the last. */
export function heightOf(rects: readonly Rect[]): number {
  if (rects.length === 0) return 0
  return Math.max(...rects.map((rect) => rect.top + rect.height)) - Math.min(...rects.map((rect) => rect.top))
}

/**
 * The surface of a text with `reserve` more pixels below it: its first line
 * from where it starts, the whole column down to the last, and the last up to
 * where the text after it starts.
 */
export function stretch(
  lines: readonly Rect[],
  reserve: number,
  column: { left: number; right: number },
  { lineHeight, textFollows }: { lineHeight: number; textFollows: boolean },
): Rect[] {
  if (lines.length === 0 || reserve <= EDGE) return [...lines]
  const first = lines[0]!
  const last = lines.at(-1)!
  const foot = Math.min(reserve, Math.max(lineHeight, last.height))
  const middleTop = first.top + first.height
  const middleBottom = last.top + last.height + reserve - foot
  const width = Math.max(1, column.right - column.left)
  return [
    { ...first, width: Math.max(1, column.right - first.left) },
    ...(middleBottom > middleTop + EDGE ? [{ left: column.left, top: middleTop, width, height: middleBottom - middleTop }] : []),
    {
      left: column.left,
      top: middleBottom,
      width: textFollows ? Math.max(1, last.left + last.width - column.left) : width,
      height: Math.max(1, foot),
    },
  ]
}

/** At most three bands make the shape: the first line, what is between, and the last. */
function bandsOf(rects: readonly Rect[]): [Band, Band, Band] | null {
  const bands = rects.map(({ left, top, width, height }): Band => ({
    left,
    right: left + width,
    top,
    bottom: top + height,
    lineHeight: height,
  }))
  const first = bands[0]
  const last = bands.at(-1)
  if (!first || !last) return null
  const part = (band: Band, top: number, bottom: number): Band => ({ ...band, top, bottom })
  if (bands.length === 1) {
    const third = (first.bottom - first.top) / 3
    return [
      part(first, first.top, first.top + third),
      part(first, first.top + third, first.bottom - third),
      part(first, first.bottom - third, first.bottom),
    ]
  }
  if (bands.length === 2) {
    const middle = (last.top + last.bottom) / 2
    return [part(first, first.top, last.top), part(last, last.top, middle), part(last, middle, last.bottom)]
  }
  const between = bands.slice(1, -1)
  const top = between[0]!.top
  return [
    part(first, first.top, top),
    {
      left: Math.min(...between.map((band) => band.left)),
      right: Math.max(...between.map((band) => band.right)),
      top,
      bottom: last.top,
      lineHeight: Math.max(...between.map((band) => band.lineHeight)),
    },
    last,
  ]
}

const number = (value: number) => String(Math.round(value * 100) / 100 || 0)

/** One shape around all the lines of a surface, rounded where they step in and out. */
export function outlineOf(rects: readonly Rect[]): Outline | null {
  const bands = bandsOf(rects)
  if (!bands) return null
  const [first, middle, last] = bands
  const left = Math.min(...bands.map((band) => band.left))
  const right = Math.max(...bands.map((band) => band.right))
  const { top } = first
  const commands: string[] = []
  const point = (x: number, y: number) => `${number(x - left)} ${number(y - top)}`
  const line = (x: number, y: number) => commands.push(`L ${point(x, y)}`)
  const curve = (cx: number, cy: number, x: number, y: number) => commands.push(`Q ${point(cx, cy)} ${point(x, y)}`)
  const corner = (band: Band) => Math.min(OUTER_RADIUS, band.lineHeight / 2, (band.right - band.left) / 2)

  /** From one band to the next along a side. `out` is 1 on the right and -1 on the left; going down on the right, up on the left. */
  const step = (from: Band, to: Band, side: 'left' | 'right') => {
    const out = side === 'right' ? 1 : -1
    const down = side === 'right' ? 1 : -1
    const boundary = side === 'right' ? to.top : from.top
    const delta = (to[side] - from[side]) * out
    if (Math.abs(delta) < EDGE) return void line(from[side], boundary)
    const limit = Math.min(from.lineHeight, to.lineHeight) / 2
    const scale = Math.min(1, Math.abs(delta) / (Math.min(OUTER_RADIUS, limit) + Math.min(INNER_RADIUS, limit)))
    const outer = Math.min(OUTER_RADIUS, limit) * scale
    const inner = Math.min(INNER_RADIUS, limit) * scale
    const [leaving, entering] = delta > 0 ? [inner, outer] : [outer, inner]
    const towards = Math.sign(delta) * out
    line(from[side], boundary - leaving * down)
    curve(from[side], boundary, from[side] + leaving * towards, boundary)
    line(to[side] - entering * towards, boundary)
    curve(to[side], boundary, to[side], boundary + entering * down)
  }

  const start = corner(first)
  const end = corner(last)
  commands.push(`M ${point(first.left + start, first.top)}`)
  line(first.right - start, first.top)
  curve(first.right, first.top, first.right, first.top + start)
  step(first, middle, 'right')
  step(middle, last, 'right')
  line(last.right, last.bottom - end)
  curve(last.right, last.bottom, last.right - end, last.bottom)
  line(last.left + end, last.bottom)
  curve(last.left, last.bottom, last.left, last.bottom - end)
  step(last, middle, 'left')
  step(middle, first, 'left')
  line(first.left, first.top + start)
  curve(first.left, first.top, first.left + start, first.top)
  commands.push('Z')
  return { left, top, width: Math.max(1, right - left), height: Math.max(1, last.bottom - top), path: commands.join(' ') }
}
