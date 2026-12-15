import { extname } from './paths.ts'
import type { ParsedAddress } from './address.ts'

/**
 * Which addresses a view or an action applies to.
 *
 * - `{ file: ['md'] }`: files with one of these extensions (lower case, no
 *   dot); `{ file: '*' }`: any file. A place inside a file counts as that file.
 * - `{ folder: true }`: any folder, the vault root included.
 * - `{ topos: 'search' }`: `topos:` addresses of that type; with `path`, only
 *   those at that path or under it (`{ topos: 'settings', path: 'markdown' }`).
 *
 * Any of them may add `test`, a last check on the parsed address, for what the
 * rest cannot say: a double extension (`.excalidraw.md`), a name pattern. It
 * must be cheap and synchronous; it makes the pattern count as narrower.
 */
export type AddressPattern = ({ file: '*' | readonly string[] } | { folder: true } | { topos: string; path?: string }) & {
  test?: (address: ParsedAddress) => boolean
}

const segments = (path: string) => path.split('/').filter(Boolean).length

/**
 * How well `pattern` fits `address`: 0 when it does not apply, higher for a
 * narrower pattern (always below 10), so the most specific candidate wins.
 */
export function patternScore(pattern: AddressPattern, address: ParsedAddress): number {
  const base = baseScore(pattern, address)
  if (base === 0 || !pattern.test) return base
  return pattern.test(address) ? base + 1 : 0
}

function baseScore(pattern: AddressPattern, address: ParsedAddress): number {
  if ('topos' in pattern) {
    if (address.scheme !== 'topos' || address.type !== pattern.topos) return 0
    if (pattern.path === undefined) return 3
    const prefix = pattern.path.replace(/^\/+|\/+$/g, '')
    const within = prefix === '' || address.path === prefix || address.path.startsWith(`${prefix}/`)
    return within ? 4 + Math.min(segments(prefix), 4) : 0
  }
  if (address.scheme !== 'path') return 0
  if ('folder' in pattern) return address.folder ? 2 : 0
  if (address.folder) return 0
  if (pattern.file === '*') return 1
  return pattern.file.includes(extname(address.path)) ? 2 : 0
}

/** The best score of any of `patterns`. */
export function bestScore(patterns: readonly AddressPattern[], address: ParsedAddress): number {
  return patterns.reduce((best, pattern) => Math.max(best, patternScore(pattern, address)), 0)
}

/** Whether some address could match both patterns. A `test` is assumed to let something through. */
export function patternsOverlap(a: AddressPattern, b: AddressPattern): boolean {
  if ('topos' in a || 'topos' in b) {
    if (!('topos' in a && 'topos' in b) || a.topos !== b.topos) return false
    const [x, y] = [a.path ?? '', b.path ?? ''].map((path) => path.replace(/^\/+|\/+$/g, ''))
    return x === '' || y === '' || x === y || x.startsWith(`${y}/`) || y.startsWith(`${x}/`)
  }
  if ('folder' in a || 'folder' in b) return 'folder' in a && 'folder' in b
  if (a.file === '*' || b.file === '*') return true
  return a.file.some((ext) => (b.file as readonly string[]).includes(ext))
}

/** Whether some address could match a pattern of each list. Two missing lists (global) overlap; one missing list does not. */
export function patternListsOverlap(a: readonly AddressPattern[] | undefined, b: readonly AddressPattern[] | undefined): boolean {
  if (!a || !b) return !a && !b
  return a.some((x) => b.some((y) => patternsOverlap(x, y)))
}
