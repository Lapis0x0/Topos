import { Service, type Context } from '@topos/cordis'
import { basename, dirname, extname, normalizeVaultPath } from './paths.ts'

/** Where a link points: a vault file plus an optional `#heading` or `#^block` part. */
export interface LinkTarget {
  path: string
  /** The part after the first `#`, without the `#` (`Heading`, `^block-id`); empty when absent. */
  subpath: string
}

/** The link resolution operations, the same on the host and the client. */
export interface LinkResolverApi {
  /**
   * Resolve link text written in `sourcePath` (`Note`, `folder/Note#Heading`,
   * `image.png`) to a vault file, following Obsidian's rules. Null when no
   * file matches.
   */
  resolve(link: string, sourcePath: string): Promise<LinkTarget | null>
}

/**
 * Service definition of link resolution (`ctx.links`). The host answers from
 * its view of the vault; the client asks the host over RPC. Phase 2 replaces
 * the host side with the metadata index without changing this interface.
 */
export abstract class LinkResolver extends Service implements LinkResolverApi {
  constructor(ctx: Context) {
    super(ctx, 'links')
  }

  abstract resolve(link: string, sourcePath: string): Promise<LinkTarget | null>
}

declare module '@topos/cordis' {
  interface Context {
    links: LinkResolver
  }
}

/** Split link text at its first `#` into the path part and the subpath. */
export function splitLinktext(link: string): { linkpath: string; subpath: string } {
  const i = link.indexOf('#')
  return i < 0 ? { linkpath: link.trim(), subpath: '' } : { linkpath: link.slice(0, i).trim(), subpath: link.slice(i + 1).trim() }
}

/**
 * Obsidian's link resolution, over a list of vault file paths:
 *
 * 1. A link that starts with `./` or `../` is a path relative to the source's folder.
 * 2. Otherwise the link is tried as a path inside the source's folder, then as a full vault path.
 * 3. Otherwise any file whose path ends with the link (at a segment boundary)
 *    matches; with several, the one in the source's folder wins, then the one
 *    with the shortest path, then the alphabetically first.
 *
 * A link without an extension also matches the same path with `.md`. Matching
 * ignores case. An empty link resolves to the source itself (`[[#Heading]]`).
 */
export function resolveLinkpath(linkpath: string, sourcePath: string, files: readonly string[]): string | null {
  if (linkpath === '') return files.includes(sourcePath) ? sourcePath : null
  const byLower = new Map<string, string>()
  for (const file of files) {
    const key = file.toLowerCase()
    if (!byLower.has(key)) byLower.set(key, file)
  }
  const variants = (path: string) => (extname(path) && byLower.has(path.toLowerCase()) ? [path] : [path, path + '.md'])
  const lookup = (path: string) => {
    for (const variant of variants(path)) {
      const hit = byLower.get(variant.toLowerCase())
      if (hit) return hit
    }
    return null
  }

  const sourceDir = dirname(sourcePath)
  if (linkpath.startsWith('./') || linkpath.startsWith('../')) {
    let resolved: string
    try {
      resolved = normalizeVaultPath(resolveRelative(sourceDir, linkpath))
    } catch {
      return null
    }
    return lookup(resolved)
  }

  let normalized: string
  try {
    normalized = normalizeVaultPath(linkpath.replace(/^\/+/, ''))
  } catch {
    return null
  }
  // the source's folder first, then the vault root
  const nearby = sourceDir === '' ? null : lookup(`${sourceDir}/${normalized}`)
  if (nearby) return nearby
  const exact = lookup(normalized)
  if (exact) return exact

  const suffixes = variants(normalized).map((v) => v.toLowerCase())
  const candidates = files.filter((file) => {
    const lower = file.toLowerCase()
    return suffixes.some((suffix) => lower === suffix || lower.endsWith('/' + suffix))
  })
  if (candidates.length === 0) return null
  const sameFolder = candidates.find((file) => dirname(file) === sourceDir)
  if (sameFolder) return sameFolder
  return [...candidates].sort((a, b) => depth(a) - depth(b) || a.length - b.length || (a < b ? -1 : a > b ? 1 : 0))[0]!
}

function depth(path: string): number {
  return path.split('/').length
}

function resolveRelative(dir: string, relative: string): string {
  const segments = dir === '' ? [] : dir.split('/')
  for (const segment of relative.split('/')) {
    if (segment === '.' || segment === '') continue
    if (segment === '..') {
      if (segments.length === 0) throw new Error('outside the vault')
      segments.pop()
    } else segments.push(segment)
  }
  return segments.join('/')
}

/** The text Obsidian shows for a link to `path` when no alias is given: the file name, without `.md`. */
export function linkDisplayName(path: string): string {
  const name = basename(path)
  return name.toLowerCase().endsWith('.md') ? name.slice(0, -3) : name
}
