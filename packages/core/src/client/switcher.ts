import type { Context } from '@topos/cordis'
import { basename, dirname, extname, normalizeVaultPath } from '../shared/index.ts'
import type { PickerItem, PickerOptions } from './dialogs.ts'

/** What the quick switcher knows about the vault when it opens. */
export interface SwitcherSource {
  /** Every file: its path and when it changed. */
  files: readonly { path: string; mtime: number }[]
  /** Files looked at, the latest first. */
  recent: readonly string[]
  /** The other names notes give themselves. */
  aliases: readonly { path: string; aliases: readonly string[] }[]
}

/** A file the switcher offers, by its own name or by an alias. */
export interface SwitcherMatch {
  path: string
  alias?: string
}

const nameOf = (path: string) => basename(path).replace(/\.md$/i, '')

/** How well a text answers the words of a query, less is better; undefined when a word is missing. */
function rank(name: string, words: readonly string[], elsewhere = ''): number | undefined {
  const text = name.toLowerCase()
  const around = elsewhere.toLowerCase()
  if (!words.every((word) => text.includes(word) || around.includes(word))) return undefined
  if (text === words.join(' ')) return 0
  if (text.startsWith(words[0]!)) return 1
  return words.every((word) => text.includes(word)) ? 2 : 3
}

/**
 * The files for a query, best first: names that start with it, then names and
 * aliases that hold it, then paths that do. Without a query, the files looked
 * at last, then the ones changed last.
 */
export function matchFiles(source: SwitcherSource, query: string): SwitcherMatch[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const seen = new Map(source.recent.map((path, i) => [path, i]))
  const place = (path: string) => seen.get(path) ?? Infinity
  if (words.length === 0) {
    return [...source.files]
      .sort((a, b) => (place(a.path) === place(b.path) ? b.mtime - a.mtime : place(a.path) - place(b.path)))
      .map(({ path }) => ({ path }))
  }
  const aliases = new Map(source.aliases.map((entry) => [entry.path, entry.aliases]))
  const found: { match: SwitcherMatch; rank: number; length: number }[] = []
  for (const { path } of source.files) {
    const own = rank(nameOf(path), words, path)
    // an alias stands in only where the name itself does not do as well
    let best = { match: { path } as SwitcherMatch, rank: own ?? Infinity, length: nameOf(path).length }
    for (const alias of aliases.get(path) ?? []) {
      const by = rank(alias, words)
      if (by !== undefined && by < best.rank) best = { match: { path, alias }, rank: by, length: alias.length }
    }
    if (best.rank !== Infinity) found.push(best)
  }
  return found.sort((a, b) => a.rank - b.rank || a.length - b.length || (a.match.path < b.match.path ? -1 : 1)).map(({ match }) => match)
}

/** The path of the note a name would create, or undefined when it cannot be a name. */
function pathFor(name: string): string | undefined {
  try {
    const path = normalizeVaultPath(extname(name) === 'md' ? name : `${name}.md`)
    return path.split('/').some((part) => part.startsWith('.')) || /[\\#^[\]|:]/.test(path) ? undefined : path
  } catch {
    return undefined
  }
}

const CREATE = 'create'

/** The quick switcher: files by name or alias, and a new note when there is none. */
export function switcherOptions(ctx: Context): PickerOptions {
  // undefined while they are on their way: until then a note may be there under another name
  let aliases: SwitcherSource['aliases'] | undefined
  const current = ctx.workspace.current()?.address
  const recent = ctx.workspace.recent().filter((address) => address !== current)
  const open = (path: string) => void ctx.workspace.open(path, { reveal: { focus: true } })
  return {
    placeholder: ctx.i18n.t('core.command.switcherPlaceholder'),
    shown: (refresh) => {
      void ctx.remote
        .service('metadata')
        .aliases()
        .catch((error: unknown) => {
          ctx.logger('switcher').warn(error)
          return []
        })
        .then((list) => {
          aliases = list
          refresh()
        })
    },
    items: (query) => {
      const files = ctx.vault.entries.getSnapshot().filter((entry) => entry.kind === 'file')
      const items = matchFiles({ files, recent, aliases: aliases ?? [] }, query).map(({ path, alias }): PickerItem => ({
        id: path,
        label: alias ?? nameOf(path),
        detail: alias ? nameOf(path) : dirname(path) || undefined,
      }))
      const name = query.trim()
      if (aliases && items.length === 0 && pathFor(name))
        items.push({ id: CREATE, label: ctx.i18n.t('core.switcher.create', { name }), detail: name })
      return items
    },
    empty: ctx.i18n.t('core.switcher.none'),
    choose: (item) => {
      if (item.id !== CREATE) return open(item.id)
      const path = pathFor(item.detail!)!
      void ctx.fs
        .write(path, new Uint8Array())
        .then(() => open(path))
        .catch((error: unknown) => ctx.logger('switcher').warn(error))
    },
  }
}
