// Icons the typesetter draws: strokes in a box of 24, round at their ends, as
// Lucide's are. An icon is one string, which is what the GPU scene's atlas
// keeps its picture by: the stroke's width, then each outline.

const SEPARATOR = '|'

export const iconOf = (stroke: number, outlines: readonly string[]): string => [stroke, ...outlines].join(SEPARATOR)

export const CHECK = iconOf(3.5, ['M6 12.5l4 4 8-9'])
export const CHEVRON_DOWN = iconOf(3, ['M6 9l6 6 6-6'])
export const CHEVRON_RIGHT = iconOf(3, ['M9 6l6 6-6 6'])

type Context2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D

/** Draws an icon `size` across, its top-left corner at `x`, `y`. */
export function strokeIcon(ctx: Context2D, icon: string, x: number, y: number, size: number, color: string): void {
  const [stroke, ...outlines] = icon.split(SEPARATOR)
  const scale = size / 24
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(scale, scale)
  ctx.strokeStyle = color
  ctx.lineWidth = Number(stroke)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  for (const outline of outlines) ctx.stroke(new Path2D(outline))
  ctx.restore()
}
