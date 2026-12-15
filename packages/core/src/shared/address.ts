import { ToposError } from './errors.ts'
import { basename, dirname, isWithin, normalizeVaultPath } from './paths.ts'

/**
 * Where something lives, as one string. Everything the interface shows has an
 * address, and every view is a view of one (architecture §5).
 *
 * - A file is its vault path, the same string a Markdown link or `[[ ]]`
 *   holds: `学习/间隔重复.md`. A place inside it follows `#`, read by the
 *   file's type: Markdown reads headings and blocks the Obsidian way,
 *   `学习/间隔重复.md#为什么有效`, `学习/间隔重复.md#^abc123`.
 * - A folder is its vault path with a trailing slash: `学习/`. The vault root
 *   is `/`.
 * - Anything that is not a file is `topos:<type>/<path>?<params>`, owned by
 *   the one plugin that claims `<type>`: `topos:search?q=复习`,
 *   `topos:backlinks?of=学习/间隔重复.md`, `topos:settings/markdown`.
 *   Characters stay as typed; only those that would end a part early are
 *   percent-encoded (`%`, `?`, `#`, and in parameters `&` and `=`).
 *
 * Positions that move as a file is edited, such as line numbers, are never
 * part of an address.
 */
export type Address = string

export type ParsedAddress = PathAddress | ToposAddress

export interface PathAddress {
  scheme: 'path'
  /** Normalized vault path; `''` is the root folder. */
  path: string
  folder: boolean
  /**
   * What follows `#` in a file's address: a place inside the file, which only
   * the file's type can read. Markdown reads `标题` as a heading and `^id` as a
   * block (`locateSubpath`); a whiteboard might read a node id.
   */
  fragment?: string
}

export interface ToposAddress {
  scheme: 'topos'
  /** Lower-case letters, digits and dashes, starting with a letter. */
  type: string
  /** Slash-separated, without leading or trailing slashes; `''` when absent. */
  path: string
  params: Readonly<Record<string, string>>
}

/**
 * The parameter an address uses to say what it is about: the backlinks of a
 * note are `topos:backlinks?of=<note>`. A view in the layout whose address
 * lacks `of` follows the current note; pinning it writes the note into `of`.
 */
export const SUBJECT_PARAM = 'of'

const PREFIX = 'topos:'
const TYPE = /^[a-z][a-z0-9-]*$/

const invalid = (input: string, why: string) => new ToposError('INVALID_ADDRESS', `${why}: ${JSON.stringify(input)}`)

/** Read an address. Throws `INVALID_ADDRESS` for anything that is not one. */
export function parseAddress(input: string): ParsedAddress {
  if (input === '') throw invalid(input, 'empty address')
  if (input.startsWith(PREFIX)) return parseTopos(input)
  if (input === '/') return { scheme: 'path', path: '', folder: true }

  const hash = input.indexOf('#')
  const pathPart = hash < 0 ? input : input.slice(0, hash)
  const fragment = hash < 0 ? undefined : input.slice(hash + 1)
  const folder = pathPart.endsWith('/')
  let path: string
  try {
    path = normalizeVaultPath(pathPart)
  } catch (error) {
    throw invalid(input, error instanceof Error ? error.message : 'invalid path')
  }
  if (path === '') throw invalid(input, 'no path')
  if (fragment === undefined) return { scheme: 'path', path, folder }
  if (folder) throw invalid(input, 'a folder has no places inside it')
  if (fragment === '') throw invalid(input, 'empty fragment')
  return { scheme: 'path', path, folder, fragment }
}

function parseTopos(input: string): ToposAddress {
  const rest = input.slice(PREFIX.length)
  const question = rest.indexOf('?')
  const head = question < 0 ? rest : rest.slice(0, question)
  const query = question < 0 ? '' : rest.slice(question + 1)
  if (head.includes('#')) throw invalid(input, 'a topos: address has no fragment')
  const slash = head.indexOf('/')
  const type = slash < 0 ? head : head.slice(0, slash)
  if (!TYPE.test(type)) throw invalid(input, 'bad type')
  const path = (slash < 0 ? '' : head.slice(slash + 1)).split('/').filter(Boolean).map(decode).join('/')
  const params: Record<string, string> = {}
  if (query) {
    for (const pair of query.split('&')) {
      if (!pair) continue
      const equals = pair.indexOf('=')
      const key = decode(equals < 0 ? pair : pair.slice(0, equals))
      if (!key) throw invalid(input, 'empty parameter name')
      params[key] = decode(equals < 0 ? '' : pair.slice(equals + 1))
    }
  }
  return { scheme: 'topos', type, path, params }
}

/** Write an address in its one canonical form: parameters sorted by name, minimal encoding. */
export function formatAddress(address: ParsedAddress): Address {
  if (address.scheme === 'path') {
    if (address.folder) return address.path === '' ? '/' : `${address.path}/`
    if (address.fragment !== undefined) return `${address.path}#${address.fragment}`
    return address.path
  }
  if (!TYPE.test(address.type)) throw new ToposError('INVALID_ADDRESS', `bad type: ${JSON.stringify(address.type)}`)
  const path = address.path
    .split('/')
    .filter(Boolean)
    .map((segment) => encode(segment, false))
    .join('/')
  const query = Object.keys(address.params)
    .sort()
    .map((key) => `${encode(key, true)}=${encode(address.params[key]!, true)}`)
    .join('&')
  return `${PREFIX}${address.type}${path ? `/${path}` : ''}${query ? `?${query}` : ''}`
}

/** The canonical form of `input`; two strings name the same thing exactly when these agree. */
export function normalizeAddress(input: string): Address {
  return formatAddress(parseAddress(input))
}

/** A `topos:` address. */
export function toposAddress(type: string, path = '', params: Readonly<Record<string, string>> = {}): Address {
  return formatAddress({ scheme: 'topos', type, path, params })
}

/** The address of the folder at a vault path; `''` gives the root, `/`. */
export function folderAddress(path: string): Address {
  return formatAddress({ scheme: 'path', path: normalizeVaultPath(path), folder: true })
}

/**
 * Where an address sits, for showing its location: a place inside a file sits in
 * its file, a file or folder in its folder. The root and `topos:` addresses
 * have no parent.
 */
export function parentAddress(address: ParsedAddress): Address | undefined {
  if (address.scheme === 'topos') return undefined
  if (address.fragment !== undefined) return address.path
  if (address.path === '') return undefined
  return folderAddress(dirname(address.path))
}

/** The last path segment of a path address, for titles when nothing better is known. */
export function addressName(address: ParsedAddress): string {
  if (address.scheme === 'topos') return address.path ? basename(address.path) : address.type
  return address.fragment ?? basename(address.path)
}

function encode(text: string, inParams: boolean): string {
  return text.replace(inParams ? /[%?#&=]/g : /[%?#/]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`)
}

/** Undo `encode`, and any other `%XX` a person typed; a lone `%` stays as it is. */
function decode(text: string): string {
  return text.replace(/%([0-9a-fA-F]{2})/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)))
}

/**
 * The address after the vault path `from` was renamed to `to`: a file,
 * folder, or place in a file inside `from` moves with it, and so do the
 * parameters of a `topos:` address that hold addresses. `paramsOf` names
 * those for a type (`'path'` meaning the path itself is a vault path); by
 * default only `of`. Anything else comes back unchanged.
 */
export function renameInAddress(
  address: Address,
  from: string,
  to: string,
  paramsOf: (type: string) => readonly string[] = () => [SUBJECT_PARAM],
): Address {
  let parsed: ParsedAddress
  try {
    parsed = parseAddress(address)
  } catch {
    return address
  }
  if (parsed.scheme === 'path') {
    if (parsed.path === '' || !isWithin(parsed.path, from)) return address
    return formatAddress({ ...parsed, path: to + parsed.path.slice(from.length) })
  }
  let changed = false
  const params = { ...parsed.params }
  let path = parsed.path
  for (const name of paramsOf(parsed.type)) {
    if (name === 'path') {
      if (path !== '' && isWithin(path, from)) {
        path = to + path.slice(from.length)
        changed = true
      }
      continue
    }
    const value = params[name]
    if (value === undefined) continue
    const moved = renameInAddress(value, from, to, paramsOf)
    if (moved !== value) {
      params[name] = moved
      changed = true
    }
  }
  return changed ? formatAddress({ ...parsed, path, params }) : address
}

/** Whether `address` is a file, folder, or place in a file at or inside the vault path `path`. */
export function addressWithin(address: Address, path: string): boolean {
  try {
    const parsed = parseAddress(address)
    return parsed.scheme === 'path' && parsed.path !== '' && isWithin(parsed.path, path)
  } catch {
    return false
  }
}
