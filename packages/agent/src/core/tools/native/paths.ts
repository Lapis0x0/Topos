/**
 * The two machine facts every native path resolves against: where relative
 * paths start, and what `~` means. Bundled into one value because the tool
 * gateway needs the exact same pair the tools use — a boundary decision made
 * against a different vault root or home directory than the write itself
 * uses is not a boundary at all.
 */
export type NativePathBoundary = Readonly<{
  /** Absolute vault root; relative paths resolve here, and it is the boundary. */
  vaultBasePath: string
  /** Absolute home directory for `~` expansion; `''` when unknown. */
  homeDir: string
}>

/**
 * Resolves a model-supplied path to an absolute, normalized filesystem path.
 *
 *   - absolute path        -> used as given (still normalized)
 *   - `~` / `~/...`        -> expanded against `boundary.homeDir`
 *   - anything else        -> resolved against `boundary.vaultBasePath`
 *
 * Pure string work, no `node:path`: this runs both inside the tools and,
 * synchronously, inside the gateway's approval decision, and those two must
 * be the same function. Separators in the result follow the shape of the
 * inputs — backslashes for a Windows-shaped path, forward slashes otherwise.
 */
export function resolveNativePathWithin(boundary: NativePathBoundary, inputPath: string): string {
  const raw = inputPath.trim()
  if (raw === '') {
    throw new Error('path must be a non-empty string.')
  }

  let candidate = raw
  if (candidate === '~' || candidate.startsWith('~/') || candidate.startsWith('~\\')) {
    if (boundary.homeDir === '') {
      throw new Error('Cannot expand "~": this machine reports no home directory. Use an absolute path.')
    }
    candidate = candidate === '~' ? boundary.homeDir : joinUnderRoot(boundary.homeDir, candidate.slice(2))
  }

  return normalizeAbsolutePath(isAbsoluteNativePath(candidate) ? candidate : joinUnderRoot(boundary.vaultBasePath, candidate))
}

/**
 * Joins with a single separator. Dropping the base's trailing separator
 * matters at a filesystem root: `'/' + '/' + rest` would read as the `//`
 * UNC prefix, and a `..` under it would then stop one level too high.
 */
const joinUnderRoot = (base: string, rest: string): string => `${base.replace(/[\\/]+$/, '')}/${rest}`

const WINDOWS_DRIVE_ROOT = /^[a-zA-Z]:[\\/]/

/**
 * True for a rooted filesystem path (`/x`, `\\server\share`, `C:\x`).
 *
 * Exported because the chat surface has to tell the two shapes of
 * `editSummary` path apart — see {@link toEditSummaryPath} — and that
 * judgment must be the same one the tools resolve with, not a second
 * `startsWith('/')` written somewhere else.
 */
export const isAbsoluteNativePath = (value: string): boolean =>
  value.startsWith('/') || value.startsWith('\\') || WINDOWS_DRIVE_ROOT.test(value)

/**
 * Collapses `.`/`..`/duplicate separators in an already-rooted path, keeping
 * the root prefix (`/`, `//server`, `C:/`) intact. `..` at the root is
 * dropped rather than escaping it, matching `path.resolve`.
 */
const normalizeAbsolutePath = (value: string): string => {
  const windows = looksLikeWindowsPath(value)
  const unified = value.replace(/\\/g, '/')

  let root = '/'
  let rest = unified.slice(1)
  const driveMatch = /^([a-zA-Z]:)\//.exec(unified)
  if (unified.startsWith('//')) {
    root = '//'
    rest = unified.slice(2)
  } else if (driveMatch) {
    root = `${driveMatch[1]}/`
    rest = unified.slice(driveMatch[0].length)
  }

  const segments: string[] = []
  for (const segment of rest.split('/')) {
    if (segment === '' || segment === '.') continue
    if (segment === '..') {
      segments.pop()
      continue
    }
    segments.push(segment)
  }

  let out = `${root}${segments.join('/')}`
  if (out.length > 1 && out.endsWith('/')) {
    out = out.slice(0, -1)
  }
  return windows ? out.replace(/\//g, '\\') : out
}

/**
 * True when `absPath` is the vault root itself or lives underneath it.
 *
 * Both arguments must already be absolute and `..`-resolved (that is what
 * `resolveNativePath` returns) — this is a boundary comparison, not a
 * normalizer, and it deliberately does not touch the filesystem so the tool
 * gateway can call it synchronously while deciding whether a call needs
 * approval.
 *
 * Case sensitivity follows the *shape* of the paths rather than
 * `Platform.isWin`: a Windows path is recognizable on sight (`C:\...` or a
 * `\\server\share` UNC prefix) and always is one when the vault lives on
 * Windows, so the judgment stays a pure function of its arguments instead of
 * depending on ambient platform state that tests would have to fake.
 */
export function isInsideVault(absPath: string, vaultBasePath: string): boolean {
  const windows = looksLikeWindowsPath(vaultBasePath) || looksLikeWindowsPath(absPath)
  const base = normalizeForComparison(vaultBasePath, windows)
  const target = normalizeForComparison(absPath, windows)
  if (base === '' || target === '') {
    return false
  }
  if (target === base) {
    return true
  }
  return target.startsWith(base === '/' ? '/' : `${base}/`)
}

/**
 * The path shape an edit review snapshot / `editSummary` records for a native
 * write: **vault-relative** for a file inside the vault, absolute for one
 * outside it.
 *
 * The chat surface's undo and review already speak vault-relative paths
 * (they resolve a `TFile` and go through the Vault API). Recording the
 * vault-relative form whenever it exists means a native edit to a note is
 * undoable and reviewable through exactly that path, with no branch —
 * the absolute form is reserved for the files that genuinely have no `TFile`,
 * where `isAbsoluteNativePath` is what tells the two apart again.
 */
export function toEditSummaryPath(absPath: string, vaultBasePath: string): string {
  if (!isInsideVault(absPath, vaultBasePath)) {
    return absPath
  }
  const relative = absPath.slice(vaultBasePath.replace(/[\\/]+$/, '').length + 1)
  // The vault root itself is not a file; if it somehow arrives here there is
  // no relative path to return, so keep the absolute one.
  return relative.length === 0 ? absPath : relative.replace(/\\/g, '/')
}

const looksLikeWindowsPath = (value: string): boolean => /^[a-zA-Z]:[\\/]/.test(value) || value.startsWith('\\\\')

/**
 * Separators unified to '/', runs of separators collapsed, trailing
 * separators dropped (except on a bare root), and — on Windows — case
 * folded. Only what a prefix comparison needs; no `..` handling, see
 * `isInsideVault`'s contract.
 */
const normalizeForComparison = (value: string, windows: boolean): string => {
  let out = value.trim().replace(/\\/g, '/')
  out = out.replace(/\/{2,}/g, '/')
  while (out.length > 1 && out.endsWith('/')) {
    out = out.slice(0, -1)
  }
  return windows ? out.toLowerCase() : out
}
