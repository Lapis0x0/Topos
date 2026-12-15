import { extname } from './paths.ts'
import type { ParsedAddress } from './address.ts'

/**
 * Which addresses a view or an action applies to.
 *
 * - `{ file: ['md'] }`: files with one of these extensions (lower case, no
 *   dot); `{ file: '*' }`: any file. A heading or block inside a file counts
 *   as that file.
 * - `{ folder: true }`: any folder, the vault root included.
 * - `{ topos: 'search' }`: `topos:` addresses of that type.
 */
export type AddressPattern = { file: '*' | readonly string[] } | { folder: true } | { topos: string }

/**
 * How well `pattern` fits `address`: 0 when it does not apply, higher for a
 * narrower pattern, so the most specific of several candidates wins.
 */
export function patternScore(pattern: AddressPattern, address: ParsedAddress): number {
  if ('topos' in pattern) return address.scheme === 'topos' && address.type === pattern.topos ? 3 : 0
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

/** Whether some address could match both patterns. */
export function patternsOverlap(a: AddressPattern, b: AddressPattern): boolean {
  if ('topos' in a || 'topos' in b) return 'topos' in a && 'topos' in b && a.topos === b.topos
  if ('folder' in a || 'folder' in b) return 'folder' in a && 'folder' in b
  if (a.file === '*' || b.file === '*') return true
  return a.file.some((ext) => (b.file as readonly string[]).includes(ext))
}

/** Whether some address could match a pattern of each list. Two missing lists (global) overlap; one missing list does not. */
export function patternListsOverlap(a: readonly AddressPattern[] | undefined, b: readonly AddressPattern[] | undefined): boolean {
  if (!a || !b) return !a && !b
  return a.some((x) => b.some((y) => patternsOverlap(x, y)))
}
