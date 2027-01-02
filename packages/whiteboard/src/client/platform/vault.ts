import type { Context } from '@topos/cordis'
import {
  basename,
  dirname,
  extname,
  isHiddenPath,
  isToposError,
  isWithin,
  joinVaultPath,
  linktextFor,
  resolveLinkpath,
  splitLinktext,
  stem,
  type FileEntry,
  type FsChange,
} from '@topos/core/client'
import type { TextSnapshot, VaultEntry, VaultEvent, VaultFile, VaultHost } from '../../platform/types.ts'

const encoder = new TextEncoder()
const decoder = new TextDecoder()

const isNote = (path: string) => extname(path) === 'md'

function entryOf(entry: FileEntry): VaultEntry {
  const name = basename(entry.path)
  return entry.kind === 'file' ? { kind: 'file', path: entry.path, name, mtime: entry.mtime } : { kind: 'folder', path: entry.path, name }
}

/** What went from a path that is no longer in the listing. */
function goneEntry(path: string, kind: FsChange['entryKind']): VaultEntry {
  const name = basename(path)
  return kind === 'file' ? { kind: 'file', path, name, mtime: 0 } : { kind: 'folder', path, name }
}

/** The vault as the board sees it, on `ctx.fs`, the client's listing and the shared Markdown files. Needs `fs`, `vault`, `vaultOps`, `remote`, `markdownFiles`. */
export function createVaultHost(ctx: Context): VaultHost {
  const listeners = new Set<{ scope: string; listener: (event: VaultEvent) => void }>()
  /** Every folder's children, made once per listing. */
  let children: { of: readonly FileEntry[]; byFolder: Map<string, VaultEntry[]> } | undefined

  const childrenOf = (folder: string): readonly VaultEntry[] => {
    const entries = ctx.vault.entries.getSnapshot()
    if (children?.of !== entries) {
      const byFolder = new Map<string, VaultEntry[]>()
      for (const entry of entries) {
        const parent = dirname(entry.path)
        const list = byFolder.get(parent)
        if (list) list.push(entryOf(entry))
        else byFolder.set(parent, [entryOf(entry)])
      }
      children = { of: entries, byFolder }
    }
    return children.byFolder.get(folder) ?? []
  }

  const emit = (event: VaultEvent) => {
    for (const { scope, listener } of [...listeners]) {
      const paths = event.type === 'rename' ? [event.entry.path, event.oldPath] : [event.entry.path]
      if (scope !== '' && !paths.some((path) => isWithin(path, scope))) continue
      try {
        listener(event)
      } catch (error) {
        ctx.logger('whiteboard').error(error)
      }
    }
  }

  const tell = (change: FsChange) => {
    if (isHiddenPath(change.path)) return
    const at = ctx.vault.entry(change.path)
    const entry = at ? entryOf(at) : goneEntry(change.path, change.entryKind)
    if (change.kind !== 'rename' || change.oldPath === undefined) {
      if (change.kind !== 'rename') emit({ type: change.kind, entry })
      return
    }
    const from = change.oldPath
    emit({ type: 'rename', entry, oldPath: from })
    if (change.entryKind === 'file') return
    // a folder's files moved with it
    for (const inside of ctx.vault.entries.getSnapshot()) {
      if (inside.path === change.path || !isWithin(inside.path, change.path)) continue
      emit({ type: 'rename', entry: entryOf(inside), oldPath: from + inside.path.slice(change.path.length) })
    }
  }

  // told once the listing has the change, so whoever hears of it can look it up
  ctx.on('fs/changed', (changes) => {
    if (listeners.size === 0) return
    // whoever listened may have gone by then, and the whiteboard with them
    void ctx.vault.settled().then(() => listeners.size > 0 && changes.forEach(tell))
  })

  const freeAttachmentPath = async (fileName: string, sourcePath: string) => {
    const dir = dirname(sourcePath)
    const ext = extname(fileName)
    const dotted = ext === '' ? '' : fileName.slice(-ext.length - 1)
    const base = ext === '' ? fileName : stem(fileName)
    for (let n = 0; ; n++) {
      const path = joinVaultPath(dir, `${base}${n === 0 ? '' : ` ${n}`}${dotted}`)
      if (!(await ctx.fs.stat(path))) return path
    }
  }

  const write = async (path: string, bytes: Uint8Array) => {
    await ctx.fs.write(path, bytes)
    await ctx.vault.settled()
  }

  const create = async (path: string, bytes: Uint8Array) => {
    if (await ctx.fs.stat(path)) throw new Error(`already exists: ${path}`)
    await write(path, bytes)
    if (!ctx.vault.entry(path)) await ctx.vault.refresh()
  }

  const readTextSnapshot = async (path: string): Promise<TextSnapshot | null> => {
    try {
      return { path, content: decoder.decode(await ctx.fs.read(path)) }
    } catch (error) {
      if (isToposError(error, 'NOT_FOUND')) return null
      throw error
    }
  }

  return {
    getEntry: (path) => {
      const entry = ctx.vault.entry(path)
      return entry ? entryOf(entry) : null
    },
    listChildren: childrenOf,
    listMarkdownFiles: () =>
      ctx.vault.entries
        .getSnapshot()
        .filter((entry) => entry.kind === 'file' && isNote(entry.path))
        .map((entry) => entryOf(entry) as VaultFile),
    readText: async (path) => (isNote(path) ? ctx.markdownFiles.read(path) : decoder.decode(await ctx.fs.read(path))),
    readBinary: async (path) => {
      const bytes = await ctx.fs.read(path)
      return bytes.slice().buffer as ArrayBuffer
    },
    getResourceUrl: (path) => ctx.remote.fileUrl(path),
    resolveLink: (linktext, sourcePath) => {
      const path = resolveLinkpath(splitLinktext(linktext).linkpath, sourcePath, ctx.vault.files())
      const entry = path === null ? undefined : ctx.vault.entry(path)
      return entry?.kind === 'file' ? (entryOf(entry) as VaultFile) : null
    },
    generateLink: (path, _sourcePath, subpath = '', alias) => {
      if (ctx.vault.entry(path)?.kind !== 'file') return null
      return `[[${linktextFor(path, ctx.vault.files())}${subpath}${alias === undefined ? '' : `|${alias}`}]]`
    },
    getAvailableAttachmentPath: freeAttachmentPath,
    ensureFolder: async (path) => {
      if (path !== '') await ctx.fs.mkdir(path)
    },
    createText: (path, content) => create(path, encoder.encode(content)),
    createBinary: (path, content) => create(path, new Uint8Array(content)),
    writeText: async (path, content) => {
      if (isNote(path)) await ctx.markdownFiles.write(path, content)
      else await write(path, encoder.encode(content))
    },
    renamePath: async (from, to) => {
      await ctx.vaultOps.rename(from, to)
      await ctx.vault.settled()
    },
    trashPath: async (path) => void (await ctx.fs.trash(path)),
    readTextSnapshot,
    createTextIfAbsent: async (path, content) => {
      if (await ctx.fs.stat(path)) return null
      await write(path, encoder.encode(content))
      return { path, content }
    },
    replaceTextIfUnchanged: async (expected, content) => {
      const now = await readTextSnapshot(expected.path)
      if (now?.content !== expected.content) return null
      await write(expected.path, encoder.encode(content))
      return { path: expected.path, content }
    },
    subscribe: (scope, listener) => {
      const entry = { scope, listener }
      listeners.add(entry)
      return () => listeners.delete(entry)
    },
  }
}
