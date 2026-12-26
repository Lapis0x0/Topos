import type { Context } from '@topos/cordis'
import { basename, dirname, extname, isToposError, isWithin, joinVaultPath, parseAddress, stem } from '../shared/index.ts'
import type { Action } from './framework/actions.ts'
import { EDGES, locateTab } from './layout/tree.ts'
import { hotkeyLabel } from './hotkeys.ts'
import { NEW_TAB } from './workspace.ts'
import { openSearch } from './views/SearchView.tsx'

/** A path in `dir` named `base` (plus ` 1`, ` 2`, … when taken) with `ext`. */
async function freePath(ctx: Context, dir: string, base: string, ext: string): Promise<string> {
  for (let n = 0; ; n++) {
    const path = joinVaultPath(dir, `${base}${n === 0 ? '' : ` ${n}`}${ext}`)
    if (!(await ctx.fs.stat(path))) return path
  }
}

/** Create an empty note in `dir` and open it, ready to be named. */
export async function newNote(ctx: Context, dir: string): Promise<string> {
  const path = await freePath(ctx, dir, ctx.i18n.t('core.file.untitled'), '.md')
  await ctx.fs.write(path, new Uint8Array())
  // a new tab still empty is where the note goes
  ctx.workspace.open(path, { newTab: ctx.workspace.current()?.address !== NEW_TAB, reveal: { title: true } })
  return path
}

/** Ask for a name and create a folder in `dir`. */
export async function newFolder(ctx: Context, dir: string): Promise<void> {
  const name = await ctx.dialogs.prompt({ title: ctx.i18n.t('core.file.newFolder'), value: ctx.i18n.t('core.file.untitledFolder') })
  if (name === null) return
  await ctx.fs.mkdir(joinVaultPath(dir, name))
}

/** Give a file or folder another name in the same folder, updating links to it. */
export async function renameTo(ctx: Context, path: string, name: string): Promise<'done' | 'exists' | 'failed'> {
  try {
    await ctx.vaultOps.rename(path, joinVaultPath(dirname(path), name))
    return 'done'
  } catch (error) {
    return isToposError(error, 'ALREADY_EXISTS') ? 'exists' : 'failed'
  }
}

/** Ask for a new name and rename the file or folder, updating links to it. */
export async function renamePath(ctx: Context, path: string): Promise<void> {
  const name = basename(path)
  const ext = extname(path)
  const value = await ctx.dialogs.prompt({
    title: ctx.i18n.t('core.file.rename'),
    value: name,
    selection: [0, ext ? stem(path).length : name.length],
    confirmLabel: ctx.i18n.t('core.file.renameConfirm'),
  })
  if (value === null || value === name) return
  const result = await renameTo(ctx, path, value)
  if (result === 'done') return
  const key = result === 'exists' ? 'core.file.exists' : 'core.file.failed'
  await ctx.dialogs.confirm({ title: ctx.i18n.t(key, { name: value }), confirmLabel: ctx.i18n.t('core.dialog.ok') })
}

/** Ask, then delete the file or folder. */
export async function deletePath(ctx: Context, path: string): Promise<void> {
  const ok = await ctx.dialogs.confirm({
    title: ctx.i18n.t('core.file.deleteTitle', { name: basename(path) }),
    message: ctx.i18n.t('core.file.deleteMessage'),
    confirmLabel: ctx.i18n.t('core.file.delete'),
    danger: true,
  })
  if (ok) await ctx.fs.remove(path)
}

/** Fuzzy-ish match: every word of the query appears in the text, in any order, ignoring case. */
export function matchesQuery(text: string, query: string): boolean {
  const haystack = text.toLowerCase()
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => haystack.includes(word))
}

/** The vault path of an address that is a file or folder; undefined for anything else. */
function pathOf(address: string): { path: string; folder: boolean } | undefined {
  const target = parseAddress(address)
  if (target.scheme !== 'path' || target.fragment !== undefined) return undefined
  return { path: target.path, folder: target.folder }
}

/** Move files and folders into a folder, keeping their names and updating links. */
export async function movePaths(ctx: Context, paths: readonly string[], folder: string): Promise<void> {
  for (const path of paths) {
    const to = joinVaultPath(folder, basename(path))
    if (to === path || isWithin(folder, path)) continue
    try {
      await ctx.vaultOps.rename(path, to)
    } catch (error) {
      const key = isToposError(error, 'ALREADY_EXISTS') ? 'core.file.exists' : 'core.file.failed'
      await ctx.dialogs.confirm({ title: ctx.i18n.t(key, { name: basename(path) }), confirmLabel: ctx.i18n.t('core.dialog.ok') })
    }
  }
}

const FILES = [{ file: '*' }] as const
const FILES_AND_FOLDERS = [{ file: '*' }, { folder: true }] as const
const FOLDERS = [{ folder: true }] as const

/** The actions core offers: palette, switcher, search, files, tabs and docks. */
export function coreActions(ctx: Context) {
  const t = (key: string, params?: Record<string, string | number>) => ctx.i18n.t(key, params)
  const register = (action: Action) => ctx.actions.register(action)
  /** The vault path of the current tab, when it shows a file. */
  const currentPath = () => {
    const address = ctx.workspace.current()?.address
    const found = address === undefined ? undefined : pathOf(address)
    return found && !found.folder ? found.path : undefined
  }
  const paths = (targets: readonly string[]) => targets.map((address) => pathOf(address)!.path)

  register({
    id: 'app.palette',
    title: () => t('core.command.palette'),
    group: 'open',
    hotkey: 'Mod+P',
    preempt: true,
    run: () => {
      // what the palette's actions act on: the focus when the palette was opened
      const chain = ctx.actions.chainAt(document.activeElement, ctx.workspace.current()?.address)
      ctx.dialogs.picker({
        placeholder: t('core.command.palettePlaceholder'),
        items: (query) =>
          ctx.actions
            .forPalette(chain)
            .filter(({ action }) => action.id !== 'app.palette')
            .map(({ action, run }) => {
              const hotkey = ctx.actions.hotkeyOf(action)
              return { id: action.id, label: action.title(run), hint: hotkey ? hotkeyLabel(hotkey) : undefined }
            })
            .filter((item) => matchesQuery(item.label, query))
            .sort((a, b) => a.label.localeCompare(b.label)),
        choose: (item) => {
          const run = ctx.actions.forPalette(chain).find(({ action }) => action.id === item.id)?.run
          if (run) ctx.actions.run(item.id, run)
        },
      })
    },
  })
  register({
    id: 'app.switcher',
    title: () => t('core.command.switcher'),
    group: 'open',
    hotkey: 'Mod+O',
    preempt: true,
    run: () =>
      ctx.dialogs.picker({
        placeholder: t('core.command.switcherPlaceholder'),
        items: (query) =>
          ctx.vault
            .files()
            .filter((path) => matchesQuery(path, query))
            .sort((a, b) => basename(a).length - basename(b).length || a.localeCompare(b))
            .map((path) => ({ id: path, label: basename(path).replace(/\.md$/i, ''), detail: dirname(path) || undefined })),
        choose: (item) => ctx.workspace.open(item.id, { reveal: { focus: true } }),
      }),
  })
  // only the desktop app has other vaults to switch to (window.toposDesktop, see shared/desktop.ts)
  const desktop = typeof window === 'undefined' ? undefined : window.toposDesktop
  if (desktop) {
    register({
      id: 'app.openVault',
      title: () => t('core.command.openVault'),
      icon: 'folder',
      group: 'open',
      run: () => void desktop.openManager(),
    })
  }
  register({
    id: 'app.search',
    title: () => t('core.command.search'),
    icon: 'search',
    group: 'open',
    hotkey: 'Mod+Shift+F',
    run: () => openSearch(ctx),
  })
  register({
    id: 'file.new',
    title: () => t('core.file.newNote'),
    icon: 'new',
    group: 'edit',
    hotkey: 'Mod+N',
    run: () => void newNote(ctx, dirname(currentPath() ?? '')),
  })
  register({
    id: 'file.openNewTab',
    title: () => t('core.action.openNewTab'),
    icon: 'tab',
    group: 'open',
    patterns: FILES,
    multiple: true,
    run: ({ targets }) => targets.forEach((address) => ctx.workspace.open(address, { newTab: true })),
  })
  register({
    id: 'file.openRight',
    title: () => t('core.action.openRight'),
    icon: 'split',
    group: 'open',
    patterns: FILES,
    header: true,
    run: ({ targets }) => {
      const current = ctx.workspace.current()
      const tab = ctx.workspace.open(targets[0]!, { newTab: true })
      const stack = current && locateTab(ctx.workspace.layout.getSnapshot(), current.id)?.stack.id
      if (stack) ctx.workspace.move(tab, { kind: 'split', stack, side: 'right' })
    },
  })
  register({
    id: 'folder.newNote',
    title: () => t('core.file.newNote'),
    icon: 'new',
    group: 'edit',
    patterns: FOLDERS,
    run: ({ targets }) => void newNote(ctx, paths(targets)[0]!),
  })
  register({
    id: 'folder.newFolder',
    title: () => t('core.file.newFolder'),
    icon: 'folder',
    group: 'edit',
    patterns: FOLDERS,
    run: ({ targets }) => newFolder(ctx, paths(targets)[0]!),
  })
  register({
    id: 'file.rename',
    title: () => t('core.file.rename'),
    icon: 'rename',
    group: 'organize',
    hotkey: 'F2',
    patterns: FILES_AND_FOLDERS,
    available: ({ targets }) => pathOf(targets[0]!)?.path !== '',
    run: ({ targets }) => renamePath(ctx, paths(targets)[0]!),
  })
  register({
    id: 'file.move',
    title: () => t('core.action.move'),
    icon: 'move',
    group: 'organize',
    patterns: FILES_AND_FOLDERS,
    multiple: true,
    available: ({ targets }) => targets.every((address) => pathOf(address)?.path !== ''),
    drop: { onto: FOLDERS, title: () => t('core.action.moveHere') },
    run: async ({ targets, destination }) => {
      const moving = paths(targets)
      if (destination !== undefined) return movePaths(ctx, moving, pathOf(destination)!.path)
      ctx.dialogs.picker({
        placeholder: t('core.action.movePlaceholder'),
        items: (query) =>
          [
            '',
            ...ctx.vault.entries
              .getSnapshot()
              .filter((entry) => entry.kind === 'directory')
              .map((entry) => entry.path),
          ]
            .filter((folder) => !moving.some((path) => isWithin(folder, path)))
            .map((folder) => ({ id: folder, label: folder === '' ? '/' : folder }))
            .filter((item) => matchesQuery(item.label, query)),
        choose: (item) => void movePaths(ctx, moving, item.id),
      })
    },
  })
  register({
    id: 'file.copyPath',
    title: () => t('core.action.copyPath'),
    icon: 'link',
    group: 'share',
    patterns: FILES_AND_FOLDERS,
    run: ({ targets }) => navigator.clipboard?.writeText(paths(targets)[0]!),
  })
  register({
    id: 'file.delete',
    title: ({ targets }) => (targets.length > 1 ? t('core.action.deleteMany', { count: targets.length }) : t('core.file.delete')),
    icon: 'trash',
    group: 'danger',
    patterns: FILES_AND_FOLDERS,
    multiple: true,
    available: ({ targets }) => targets.every((address) => pathOf(address)?.path !== ''),
    run: async ({ targets }) => {
      for (const path of paths(targets)) await deletePath(ctx, path)
    },
  })
  register({
    id: 'tab.new',
    title: () => t('core.tabs.new'),
    icon: 'plus',
    group: 'open',
    hotkey: 'Mod+T',
    run: () => void ctx.workspace.open(NEW_TAB, { newTab: true }),
  })
  register({
    id: 'tab.close',
    title: () => t('core.command.closeTab'),
    icon: 'close',
    group: 'open',
    available: () => ctx.workspace.current() !== undefined,
    run: () => ctx.workspace.close(ctx.workspace.current()!.id),
  })
  register({
    id: 'tab.reopen',
    title: () => t('core.command.reopenTab'),
    group: 'open',
    hotkey: 'Mod+Shift+T',
    run: () => void ctx.workspace.reopenClosed(),
  })
  register({
    id: 'tab.back',
    title: () => t('core.pane.back'),
    icon: 'back',
    group: 'open',
    hotkey: 'Mod+[',
    available: () => (ctx.workspace.current()?.back.length ?? 0) > 0,
    run: () => ctx.workspace.back(ctx.workspace.current()!.id),
  })
  register({
    id: 'tab.forward',
    title: () => t('core.pane.forward'),
    icon: 'forward',
    group: 'open',
    hotkey: 'Mod+]',
    available: () => (ctx.workspace.current()?.forward.length ?? 0) > 0,
    run: () => ctx.workspace.forward(ctx.workspace.current()!.id),
  })
  for (const edge of EDGES) {
    register({
      id: `layout.toggle.${edge}`,
      title: () => t(`core.layout.toggle.${edge}`),
      group: 'open',
      run: () => ctx.workspace.toggleDock(edge),
    })
  }
}
coreActions.inject = ['actions', 'dialogs', 'i18n', 'workspace', 'vault', 'fs', 'vaultOps']
