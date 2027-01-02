/** Where a window is, or a part of a screen. */
export interface Bounds {
  x: number
  y: number
  width: number
  height: number
}

/** How much of a window must be on a screen for it to be found and moved, in pixels. */
const IN_SIGHT = 80

/**
 * Where a window opens: where it was, if its top edge is still on a screen
 * (one may have been unplugged), else at its usual size over the middle of `over`.
 */
export function placeWindow(
  saved: Bounds | undefined,
  screens: readonly Bounds[],
  usual: Pick<Bounds, 'width' | 'height'>,
  over: Bounds,
): Bounds {
  const valid = saved && [saved.x, saved.y, saved.width, saved.height].every(Number.isFinite)
  if (
    valid &&
    screens.some(
      (screen) =>
        Math.min(saved.x + saved.width, screen.x + screen.width) - Math.max(saved.x, screen.x) >= IN_SIGHT &&
        saved.y >= screen.y &&
        saved.y + IN_SIGHT <= screen.y + screen.height,
    )
  )
    return { x: saved.x, y: saved.y, width: saved.width, height: saved.height }
  return {
    ...usual,
    x: Math.round(over.x + (over.width - usual.width) / 2),
    y: Math.max(over.y, Math.round(over.y + (over.height - usual.height) / 2)),
  }
}
