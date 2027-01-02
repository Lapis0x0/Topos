import { assistantSettings } from '../assistants.ts'
import type { Context } from '@topos/cordis'
import {
  ADDRESSES_MIME,
  addressAround,
  allTabs,
  parseAddress,
  resolveLinkpath,
  settingsAddress,
  splitLinktext,
  type FileEntry,
} from '@topos/core/client'
import { mountRendered } from '@topos/markdown/client'
import { ensureMath, importTemml, isMathReady, openMarkdownText, renderHTML } from '@topos/markdown-editor'
import type { MenuEntry } from '@topos/ui'
import { chatIconPath } from '../../platform/icon-paths.ts'
import { fileAt, folderAt, Keymap, type App, type TFile } from '../../platform/app.ts'
import { Modals } from '../../platform/modals.ts'
import type { AgentConnection } from '../connection.ts'
import { drawDiagrams } from './diagrams.ts'
import { followSelection, noteViewState } from './editor.ts'

const LOCAL = 'topos.agent.'

const toFile = ({ path, mtime }: FileEntry): TFile => ({ ...fileAt(path), mtime })

/** The vault path of a file's address, whatever place in the file it names. */
function fileOf(address: string | undefined): string | null {
  if (!address) return null
  const target = parseAddress(address)
  return target.scheme === 'path' && !target.folder ? target.path : null
}

/** The chat's `App` on the services of `ctx`. One for the plugin, but for the dialogs, which are each view's own. */
export function createApp(ctx: Context, connection: AgentConnection): (modals?: Modals) => App {
  const { vault, workspace, actions, dialogs, notifications, i18n } = ctx
  const entryOf = (path: string, kind: FileEntry['kind']) => {
    const entry = vault.entry(path)
    return entry?.kind === kind ? entry : null
  }
  const keymap = new Keymap()

  const activePath = () =>
    fileOf(workspace.current()?.address) ??
    workspace
      .recent()
      .map(fileOf)
      .find((path) => path !== null) ??
    null

  const shared: Omit<App, 'modals'> = {
    keymap,
    vault: {
      getName: () => connection.vault.getSnapshot()?.name ?? '',
      getFileByPath: (path) => {
        const entry = entryOf(path, 'file')
        return entry && toFile(entry)
      },
      getFolderByPath: (path) => (path === '' || entryOf(path, 'directory') ? folderAt(path) : null),
      getFiles: () => vault.entries.getSnapshot().flatMap((entry) => (entry.kind === 'file' ? [toFile(entry)] : [])),
      getFolders: () => vault.entries.getSnapshot().flatMap((entry) => (entry.kind === 'directory' ? [folderAt(entry.path)] : [])),
      pathOf: (absolutePath) => {
        const root = connection.vault.getSnapshot()?.path
        if (!root) return null
        if (absolutePath === root) return ''
        const inside = absolutePath.startsWith(`${root}/`) ? absolutePath.slice(root.length + 1) : null
        return inside?.replace(/\/$/, '') ?? null
      },
      read: async ({ path }) => new TextDecoder().decode(await ctx.fs.read(path)),
      readBinary: ({ path }) => ctx.fs.read(path),
      create: async (path, content) => {
        await ctx.fs.write(path, new TextEncoder().encode(content))
        await vault.refresh()
        return fileAt(path)
      },
      onChange: (listener) => ctx.on('fs/changed', (changes) => listener(changes.map(({ path }) => path))) as () => void,
    },
    workspace: {
      getActiveFile: () => {
        const path = activePath()
        const entry = path === null ? null : entryOf(path, 'file')
        return entry && toFile(entry)
      },
      getActiveViewState: () => noteViewState(ctx, activePath()),
      openableExtensions: () => [
        ...new Set(
          ctx.views.definitions
            .getSnapshot()
            .flatMap(({ scale, patterns }) =>
              scale === 'page' ? patterns.flatMap((pattern) => ('file' in pattern && pattern.file !== '*' ? [...pattern.file] : [])) : [],
            ),
        ),
      ],
      onActiveFileChange: (listener) => workspace.layout.subscribe(listener),
      onNoteSelection: (listener) => followSelection(ctx, activePath, listener),
      getOpenFiles: () => {
        const open = new Set(allTabs(workspace.layout.getSnapshot()).map(({ tab }) => fileOf(tab.address)))
        const active = activePath()
        return [...new Set([active, ...open])].flatMap((path) => {
          const entry = path !== null && open.has(path) ? entryOf(path, 'file') : null
          return entry ? [toFile(entry)] : []
        })
      },
      openFile: (path, { newTab, at } = {}) => {
        workspace.open(path, { newTab, reveal: at?.line === undefined ? { focus: true } : { line: at.line - 1, focus: true } })
      },
      openLinkText: async (link, sourcePath, newTab) => {
        const { linkpath, subpath } = splitLinktext(decodeURI(link))
        const path = resolveLinkpath(linkpath, sourcePath, vault.files())
        if (path === null) shared.notice(i18n.t('agent.chat.linkMissing', { link: linkpath }))
        else workspace.open(subpath ? `${path}#${subpath}` : path, { newTab, reveal: { focus: true } })
      },
    },
    pendingEdits: {
      subscribe: ctx.pendingEdits.originals.subscribe,
      getSnapshot: ctx.pendingEdits.originals.getSnapshot,
      show: async (path) => {
        const original = ctx.pendingEdits.originals.getSnapshot().get(path)
        if (!path.endsWith('.md') || original === undefined) return void workspace.open(path, { reveal: { focus: true } })
        const before = openMarkdownText(original).text.split('\n')
        const now = (await ctx.markdownFiles.read(path)).split('\n')
        const line = now.findIndex((text, index) => text !== before[index])
        workspace.open(path, { reveal: { line: line === -1 ? now.length - 1 : line, focus: true } })
      },
      takeBack: async (path) => {
        const original = ctx.pendingEdits.originals.getSnapshot().get(path)
        if (original === undefined) return
        if (path.endsWith('.md')) await ctx.markdownFiles.write(path, openMarkdownText(original).text)
        else await ctx.fs.write(path, new TextEncoder().encode(original))
        ctx.pendingEdits.set(path, null)
      },
    },
    notice: (message, file) =>
      void notifications.show({
        message,
        ...(file !== undefined && {
          action: { id: 'file.openNewTab', targets: [file], label: i18n.t('agent.common.open') },
          timeout: 10_000,
        }),
      }),
    showMenu: (items, at) => {
      const entries = items.map(({ title, icon, danger, checked, disabled, onClick }, index): MenuEntry => {
        const path = icon && chatIconPath(icon)
        return { id: String(index), label: title, icon: path ? { path } : undefined, danger, checked, disabled, run: onClick }
      })
      actions.showEntries(i18n.t('agent.menu'), entries, at)
    },
    confirm: ({ title, message, ctaText }) => dialogs.confirm({ title, message, confirmLabel: ctaText }),
    renderMarkdown: (element, markdown, sourcePath, onDraw) => {
      const stopRendering = mountRendered(ctx, element, markdown, { sourcePath, embedChain: [] }, { breaks: true })
      let gone = false
      const drawn = () => {
        if (gone) return
        onDraw()
        drawDiagrams(element, () => gone || onDraw())
      }
      // formulas are drawn again once the library is there: everything drawn since goes with the old elements
      if (!isMathReady() && element.querySelector('.om-math-source')) ensureMath(importTemml, drawn)
      drawn()
      return () => {
        gone = true
        stopRendering()
      }
    },
    renderMath: (element, source, display) => {
      const draw = () => {
        element.innerHTML = renderHTML(display ? `$$\n${source}\n$$` : `\\(${source}\\)`)
        const math = element.querySelector('.om-math, .om-math-block, .om-math-source')
        if (math) element.replaceChildren(math)
      }
      if (!isMathReady()) ensureMath(importTemml, () => element.isConnected && draw())
      draw()
    },
    insertMarkdown: (markdown) => {
      const editor = ctx.markdown.activeEditor
      if (!editor?.dom.isConnected || fileOf(addressAround(editor.dom)) !== activePath()) return false
      editor.dispatch({ ...editor.state.replaceSelection(markdown), userEvent: 'input.paste', scrollIntoView: true })
      return true
    },
    loadLocal: (key) => {
      try {
        return localStorage.getItem(LOCAL + key)
      } catch {
        // storage is not there in a private window: nothing was kept
        return null
      }
    },
    saveLocal: (key, value) => {
      try {
        if (value === null) localStorage.removeItem(LOCAL + key)
        else localStorage.setItem(LOCAL + key, value)
      } catch {
        // as above: it lives as long as the view
      }
    },
    draggedPaths: (data) => {
      const addresses = data?.getData(ADDRESSES_MIME)
      if (!addresses) return []
      return (JSON.parse(addresses) as string[]).flatMap((address) => {
        const target = parseAddress(address)
        return target.scheme === 'path' ? [target.path] : []
      })
    },
    isDragged: (data) => data?.types.includes(ADDRESSES_MIME) ?? false,
    pathOfDropped: (file) => window.toposDesktop?.pathForFile(file) || null,
    assistants: assistantSettings(ctx),
    openSettings: (tab = 'agent') => void workspace.openModal(settingsAddress(`ai/${tab}`)),
  }
  return (modals = new Modals()) => ({ ...shared, modals })
}
