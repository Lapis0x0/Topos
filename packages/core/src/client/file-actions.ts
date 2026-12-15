import type { Context } from '@topos/cordis'
import { basename, dirname, extname, isToposError, joinVaultPath, parseAddress, stem } from '../shared/index.ts'
import { EDGES } from './layout/tree.ts'
import { hotkeyLabel } from './commands.ts'
import { openSearch } from './ui/SearchPanel.tsx'

/** A path in `dir` named `base` (plus ` 1`, ` 2`, … when taken) with `ext`. */
async function freePath(ctx: Context, dir: string, base: string, ext: string): Promise<string> {
  for (let n = 0; ; n++) {
    const path = joinVaultPath(dir, `${base}${n === 0 ? '' : ` ${n}`}${ext}`)
    if (!(await ctx.fs.stat(path))) return path
  }
}

/** Create an empty note in `dir` and open it. */
export async function newNote(ctx: Context, dir: string): Promise<string> {
  const path = await freePath(ctx, dir, ctx.i18n.t('core.file.untitled'), '.md')
  await ctx.fs.write(path, new Uint8Array())
  ctx.workspace.open(path, { newTab: true })
  return path
}

/** Ask for a name and create a folder in `dir`. */
export async function newFolder(ctx: Context, dir: string): Promise<void> {
  const name = await ctx.dialogs.prompt({ title: ctx.i18n.t('core.file.newFolder'), value: ctx.i18n.t('core.file.untitledFolder') })
  if (name === null) return
  await ctx.fs.mkdir(joinVaultPath(dir, name))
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
  try {
    await ctx.vaultOps.rename(path, joinVaultPath(dirname(path), value))
  } catch (error) {
    const key = isToposError(error, 'ALREADY_EXISTS') ? 'core.file.exists' : 'core.file.failed'
    await ctx.dialogs.confirm({ title: ctx.i18n.t(key, { name: value }), confirmLabel: ctx.i18n.t('core.dialog.ok') })
  }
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

/** The context menu for a file or folder in the file tree. */
export function showFileMenu(ctx: Context, x: number, y: number, path: string, kind: 'file' | 'directory'): void {
  const dir = kind === 'directory' ? path : dirname(path)
  const t = (key: string) => ctx.i18n.t(key)
  ctx.dialogs.menu(x, y, [
    { label: t('core.file.newNote'), run: () => void newNote(ctx, dir) },
    { label: t('core.file.newFolder'), run: () => newFolder(ctx, dir) },
    { label: t('core.file.rename'), run: () => renamePath(ctx, path) },
    { label: t('core.file.delete'), run: () => deletePath(ctx, path), danger: true },
  ])
}

/** The commands core offers: palette, quick switcher, and file and tab commands. */
export function coreCommands(ctx: Context) {
  const t = (key: string) => ctx.i18n.t(key)
  /** The vault path of the current tab, when it shows a file. */
  const activePath = () => {
    const address = ctx.workspace.current()?.address
    if (address === undefined) return undefined
    const target = parseAddress(address)
    return target.scheme === 'path' && !target.folder ? target.path : undefined
  }

  ctx.commands.register({
    id: 'app.palette',
    title: () => t('core.command.palette'),
    hotkey: 'Mod+P',
    run: () =>
      ctx.dialogs.picker({
        placeholder: t('core.command.palettePlaceholder'),
        items: (query) =>
          ctx.commands
            .available()
            .filter((c) => c.id !== 'app.palette')
            .map((c) => ({ id: c.id, label: c.title(), hint: c.hotkey ? hotkeyLabel(c.hotkey) : undefined }))
            .filter((item) => matchesQuery(item.label, query))
            .sort((a, b) => a.label.localeCompare(b.label)),
        choose: (item) => void ctx.commands.execute(item.id),
      }),
  })
  ctx.commands.register({
    id: 'app.switcher',
    title: () => t('core.command.switcher'),
    hotkey: 'Mod+O',
    run: () =>
      ctx.dialogs.picker({
        placeholder: t('core.command.switcherPlaceholder'),
        items: (query) =>
          ctx.vault
            .files()
            .filter((path) => matchesQuery(path, query))
            .sort((a, b) => basename(a).length - basename(b).length || a.localeCompare(b))
            .map((path) => ({ id: path, label: basename(path).replace(/\.md$/i, ''), detail: dirname(path) || undefined })),
        choose: (item) => ctx.workspace.open(item.id),
      }),
  })
  ctx.commands.register({
    id: 'app.search',
    title: () => t('core.command.search'),
    hotkey: 'Mod+Shift+F',
    run: () => openSearch(ctx),
  })
  ctx.commands.register({
    id: 'file.new',
    title: () => t('core.file.newNote'),
    hotkey: 'Mod+N',
    run: () => void newNote(ctx, dirname(activePath() ?? '')),
  })
  ctx.commands.register({
    id: 'file.rename',
    title: () => t('core.command.renameFile'),
    available: () => activePath() !== undefined,
    run: () => renamePath(ctx, activePath()!),
  })
  ctx.commands.register({
    id: 'file.delete',
    title: () => t('core.command.deleteFile'),
    available: () => activePath() !== undefined,
    run: () => deletePath(ctx, activePath()!),
  })
  ctx.commands.register({
    id: 'tab.close',
    title: () => t('core.command.closeTab'),
    available: () => ctx.workspace.current() !== undefined,
    run: () => ctx.workspace.close(ctx.workspace.current()!.id),
  })
  ctx.commands.register({
    id: 'tab.reopen',
    title: () => t('core.command.reopenTab'),
    hotkey: 'Mod+Shift+T',
    run: () => void ctx.workspace.reopenClosed(),
  })
  ctx.commands.register({
    id: 'tab.back',
    title: () => t('core.pane.back'),
    hotkey: 'Mod+[',
    available: () => (ctx.workspace.current()?.back.length ?? 0) > 0,
    run: () => ctx.workspace.back(ctx.workspace.current()!.id),
  })
  ctx.commands.register({
    id: 'tab.forward',
    title: () => t('core.pane.forward'),
    hotkey: 'Mod+]',
    available: () => (ctx.workspace.current()?.forward.length ?? 0) > 0,
    run: () => ctx.workspace.forward(ctx.workspace.current()!.id),
  })
  for (const edge of EDGES) {
    ctx.commands.register({
      id: `layout.toggle.${edge}`,
      title: () => t(`core.layout.toggle.${edge}`),
      run: () => ctx.workspace.toggleDock(edge),
    })
  }
}
coreCommands.inject = ['commands', 'dialogs', 'i18n', 'workspace', 'vault', 'fs', 'vaultOps']
