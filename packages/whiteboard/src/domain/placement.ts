// Where a card goes when nobody said where — the other half of `edit_board`'s
// optional coordinates.
//
// This is the *only* thing a caller cannot express with coordinates, which is
// why it is the only placement behaviour that exists. There is no anchor, no
// direction, no grid and no column count: every one of those says something
// an `x` and a `y` already say, and offering both would make a caller choose
// between two spellings of one thing and leave two paths to keep in step.
// What coordinates genuinely cannot say is "somewhere sensible, not on top of
// anything" — so that is what this answers, and nothing else.
//
// The rule: start beside what the card should follow (the one before it in
// the same batch, or everything already on the board), then step right until
// it fits.
//
// The prohibition: **never move a node that is already there.** Pushing
// neighbours aside to make room is a re-layout nobody asked for, and
// re-layout is open only to an explicit request (`arrange`). So placement
// searches for space; it never makes space. The worst it can do is put a card
// further away than the prettiest spot.
//
// Groups are not obstacles. A group is a frame drawn behind its members, and
// membership is geometric — landing a new card inside one is how a card joins
// it, so treating the frame as occupied would make "add this to that group"
// impossible to express.

import type { BoardNode } from './fileFormat.ts'

/** Gap left between a placed card and whatever it was placed against. */
export const PLACEMENT_GAP = 40

/**
 * How many steps the search takes before giving up and stacking at the last
 * candidate. Reached only on a board dense enough that the whole ray is
 * occupied, where any answer is arbitrary; the cap exists so a pathological
 * board cannot spin.
 */
const MAX_PLACEMENT_STEPS = 500

export type Rect = Readonly<{ x: number; y: number; w: number; h: number }>
export type Size = Readonly<{ w: number; h: number }>
export type Point = Readonly<{ x: number; y: number }>

/**
 * Every rectangle a new card must avoid. Group frames are filtered out here
 * rather than by each caller, so no call site can forget why.
 */
export function collectObstacles(nodes: readonly BoardNode[]): Rect[] {
  return nodes.filter((node) => node.type !== 'group').map(({ x, y, w, h }) => ({ x, y, w, h }))
}

/**
 * Several cards put down at once, at `center`: in rows of about as many as
 * there are rows, left to right in the order given, none on another. The
 * middle of it all is at `center`, where a single card's would be.
 */
export function placeInRows(sizes: readonly Size[], center: Point): Point[] {
  const perRow = Math.ceil(Math.sqrt(sizes.length))
  const rows: { sizes: Size[]; w: number; h: number }[] = []
  for (let i = 0; i < sizes.length; i += perRow) {
    const row = sizes.slice(i, i + perRow)
    rows.push({
      sizes: row,
      w: row.reduce((sum, size) => sum + size.w, 0) + PLACEMENT_GAP * (row.length - 1),
      h: Math.max(...row.map((size) => size.h)),
    })
  }
  const width = Math.max(0, ...rows.map((row) => row.w))
  const height = rows.reduce((sum, row) => sum + row.h, 0) + PLACEMENT_GAP * (rows.length - 1)
  const places: Point[] = []
  let y = center.y - height / 2
  for (const row of rows) {
    let x = center.x - width / 2
    for (const size of row.sizes) {
      places.push({ x: Math.round(x), y: Math.round(y) })
      x += size.w + PLACEMENT_GAP
    }
    y += row.h + PLACEMENT_GAP
  }
  return places
}

/**
 * `after` is what the card should sit beside — the previous card of the same
 * batch. Null measures against everything already placed instead, so the
 * first card of a batch lands beside the work rather than on top of it; on an
 * empty board that leaves the origin, which is the one case where "beside"
 * has nothing to be beside.
 */
export function placeCard(obstacles: readonly Rect[], size: Size, after: Rect | null = null): Point {
  const from = after ?? boundsOf(obstacles)
  const seed = from ? { x: from.x + from.w + PLACEMENT_GAP, y: from.y } : { x: 0, y: 0 }
  return findFreeSpot(seed, size, obstacles)
}

/**
 * A card that belongs to one particular card — an excerpt beside the PDF it
 * was taken from: in the column just right of `source`, top-aligned with it,
 * in the first free slot going down.
 *
 * `placeCard`'s search turned a quarter: it walks right because a batch
 * reads left to right, and this walks down because what is kept beside a
 * source reads like notes in its margin — the second excerpt under the
 * first, not further away from the page it came from. Still one axis and
 * still no moving of anything already there; a slot is skipped by jumping
 * past whatever filled it, so the column packs.
 */
export function placeBeside(obstacles: readonly Rect[], size: Size, source: Rect): Point {
  let candidate: Rect = {
    x: source.x + source.w + PLACEMENT_GAP,
    y: source.y,
    w: size.w,
    h: size.h,
  }
  for (let step = 0; step < MAX_PLACEMENT_STEPS; step += 1) {
    const blocking = obstacles.filter((obstacle) => overlaps(obstacle, candidate))
    if (blocking.length === 0) break
    const below = Math.max(...blocking.map((obstacle) => obstacle.y + obstacle.h))
    candidate = { ...candidate, y: below + PLACEMENT_GAP }
  }
  return { x: candidate.x, y: candidate.y }
}

/**
 * Walks right from `seed` until the card fits. Searching along one axis
 * (rather than spiralling) keeps the result predictable: a card lands after
 * what it follows, further out if it has to, and never behind it.
 */
function findFreeSpot(seed: Point, size: Size, obstacles: readonly Rect[]): Point {
  let candidate: Rect = { ...seed, w: size.w, h: size.h }
  for (let step = 0; step < MAX_PLACEMENT_STEPS; step += 1) {
    if (!obstacles.some((obstacle) => overlaps(obstacle, candidate))) {
      return { x: candidate.x, y: candidate.y }
    }
    candidate = { ...candidate, x: candidate.x + candidate.w + PLACEMENT_GAP }
  }
  return { x: candidate.x, y: candidate.y }
}

function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y
}

function boundsOf(rects: readonly Rect[]): Rect | null {
  if (rects.length === 0) return null
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const rect of rects) {
    minX = Math.min(minX, rect.x)
    minY = Math.min(minY, rect.y)
    maxX = Math.max(maxX, rect.x + rect.w)
    maxY = Math.max(maxY, rect.y + rect.h)
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY }
}
