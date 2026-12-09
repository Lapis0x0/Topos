import { ToposError } from './errors.ts'

/**
 * Vault paths are POSIX-style, relative to the vault root, without a leading
 * or trailing slash: `notes/today.md`. The root itself is the empty string.
 * Every service that takes a path normalizes it with `normalizeVaultPath`
 * first, so a path can never name anything outside the vault.
 */
export function normalizeVaultPath(input: string): string {
  if (input.includes('\0')) throw new ToposError('INVALID_PATH', `path contains a NUL byte: ${JSON.stringify(input)}`)
  const slashed = input.replace(/\\/g, '/')
  if (slashed.startsWith('/') || /^[a-zA-Z]:/.test(slashed)) {
    throw new ToposError('INVALID_PATH', `path must be relative to the vault: ${input}`)
  }
  const segments: string[] = []
  for (const segment of slashed.split('/')) {
    if (segment === '' || segment === '.') continue
    if (segment === '..') throw new ToposError('INVALID_PATH', `path must stay inside the vault: ${input}`)
    segments.push(segment)
  }
  return segments.join('/')
}

/** The last segment of a path: `a/b.md` → `b.md`. */
export function basename(path: string): string {
  const i = path.lastIndexOf('/')
  return i < 0 ? path : path.slice(i + 1)
}

/** Everything before the last segment: `a/b.md` → `a`; a top-level path gives the root `''`. */
export function dirname(path: string): string {
  const i = path.lastIndexOf('/')
  return i < 0 ? '' : path.slice(0, i)
}

/** The lower-case extension without its dot: `a/B.MD` → `md`; no extension gives `''`. */
export function extname(path: string): string {
  const name = basename(path)
  const i = name.lastIndexOf('.')
  return i <= 0 ? '' : name.slice(i + 1).toLowerCase()
}

/** The last segment without its extension: `a/b.md` → `b`. */
export function stem(path: string): string {
  const name = basename(path)
  const i = name.lastIndexOf('.')
  return i <= 0 ? name : name.slice(0, i)
}

/** Join vault path segments and normalize the result. */
export function joinVaultPath(...parts: string[]): string {
  return normalizeVaultPath(parts.filter(Boolean).join('/'))
}

/** Whether any segment of the path starts with a dot (`.topos/…`, `.git/…`): hidden from listings and the watcher. */
export function isHiddenPath(path: string): boolean {
  return path.split('/').some((segment) => segment.startsWith('.'))
}

/** Whether `path` is `ancestor` itself or lies inside it. */
export function isWithin(path: string, ancestor: string): boolean {
  return ancestor === '' || path === ancestor || path.startsWith(ancestor + '/')
}
