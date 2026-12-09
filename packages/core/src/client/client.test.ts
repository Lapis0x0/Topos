import { describe, expect, it } from 'vitest'
import { Context, Service } from '@topos/cordis'
import { I18n, translate } from './i18n.ts'
import { Sidebar, ViewRegistry, type ViewDefinition } from './registries.ts'
import { Vault } from './vault.ts'
import { Workspace } from './workspace.ts'
import { Commands, Dialogs, coreCommands, coreContributions, matchesHotkey, hotkeyLabel } from './index.ts'
import { VaultOps } from '../shared/index.ts'

/** Stands in for the RPC client, which these registrations only need at render time. */
class StubRemote extends Service {
  constructor(ctx: Context) {
    super(ctx, 'remote')
  }
}

class TestVaultOps extends VaultOps {
  async rename() {
    return { updated: [] }
  }
}
import { MemoryFileSystem } from '../testing/memory-fs.ts'
import { loadAndUnload } from '../testing/lifecycle.ts'

const Dummy = () => null
const view = (id: string, extensions: ViewDefinition['extensions'], priority?: number): ViewDefinition => ({
  id,
  extensions,
  mode: 'page',
  component: Dummy,
  priority,
})

async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0))
}

describe('view registry', () => {
  it('picks the highest-priority view for an extension, falling back to "*"', async () => {
    const root = new Context()
    await root.use(ViewRegistry)
    root.views.register(view('fallback', '*', -1000))
    root.views.register(view('md', ['md']))
    root.views.register(view('md-better', ['md'], 10))
    expect(root.views.resolve('a/b.MD', 'page')?.id).toBe('md-better')
    expect(root.views.resolve('x.png', 'page')?.id).toBe('fallback')
    expect(root.views.resolve('a/b.md', 'card')).toBeUndefined()
  })

  it("drops a plugin's views when the plugin unloads", async () => {
    const root = new Context()
    await root.use(ViewRegistry)
    const plugin = (ctx: Context) => {
      ctx.views.register(view('md', ['md']))
    }
    plugin.inject = ['views']
    const { before, loaded, after } = await loadAndUnload(root, plugin)
    expect(loaded['service:views']).toEqual(['md'])
    expect(after).toEqual(before)
    expect(root.views.resolve('a.md', 'page')).toBeUndefined()
  })
})

describe('i18n', () => {
  it('falls back to English, then to the key, and fills parameters', () => {
    const messages = [{ en: { a: 'A {n}', b: 'B' }, zh: { a: '甲 {n}' } }]
    expect(translate(messages, 'zh', 'a', { n: 1 })).toBe('甲 1')
    expect(translate(messages, 'zh', 'b')).toBe('B')
    expect(translate(messages, 'zh', 'c')).toBe('c')
  })

  it('resolves the locale at call time', async () => {
    const root = new Context()
    await root.use(I18n, { locale: 'en' })
    root.i18n.define({ en: { hi: 'Hello' }, zh: { hi: '你好' } })
    expect(root.i18n.t('hi')).toBe('Hello')
    root.i18n.locale.set('zh')
    expect(root.i18n.t('hi')).toBe('你好')
  })
})

describe('workspace', () => {
  async function setup(files: Record<string, string> = {}) {
    const root = new Context()
    await root.use(MemoryFileSystem, files)
    await root.use(Workspace, { clientKind: 'test', saveDelay: 0 })
    await settle()
    return { root, fs: root.fs as MemoryFileSystem }
  }

  it('opens, activates and closes tabs', async () => {
    const { root } = await setup()
    root.workspace.open('a.md')
    root.workspace.open('b.md')
    root.workspace.open('a.md')
    let layout = root.workspace.layout.getSnapshot()
    expect(layout.tabs.map((t) => t.path)).toEqual(['a.md', 'b.md'])
    expect(root.workspace.activeTab()?.path).toBe('a.md')
    root.workspace.close(layout.active!)
    layout = root.workspace.layout.getSnapshot()
    expect(layout.tabs.map((t) => t.path)).toEqual(['b.md'])
    expect(root.workspace.activeTab()?.path).toBe('b.md')
  })

  it('saves tabs and view states, and restores them in a new session', async () => {
    const { root, fs } = await setup()
    root.workspace.open('a.md')
    root.workspace.open('b.md')
    root.workspace.setViewState(root.workspace.activeTab()!.id, { anchor: 7, scrollTop: 120 })
    await root.workspace.flush()
    await settle()
    expect(fs.text('.topos/workspace/test.json')).toContain('"scrollTop": 120')

    const next = new Context()
    await next.use(MemoryFileSystem, { '.topos/workspace/test.json': fs.text('.topos/workspace/test.json')! })
    await next.use(Workspace, { clientKind: 'test' })
    await settle()
    const tab = next.workspace.activeTab()!
    expect(tab.path).toBe('b.md')
    expect(next.workspace.viewState(tab.id)).toEqual({ anchor: 7, scrollTop: 120 })
    expect(next.workspace.layout.getSnapshot().tabs.map((t) => t.path)).toEqual(['a.md', 'b.md'])
  })

  it('ignores a malformed layout', async () => {
    const { root } = await setup({ '.topos/workspace/test.json': '{"version":1,"tabs":[{"id":3}],"active":"x"}' })
    expect(root.workspace.layout.getSnapshot()).toEqual({ version: 1, tabs: [], active: null })
  })

  it('follows renames and closes tabs of deleted files', async () => {
    const { root, fs } = await setup({ 'dir/a.md': 'a', 'b.md': 'b' })
    root.workspace.open('dir/a.md')
    root.workspace.open('b.md')
    await fs.rename('dir', 'moved')
    expect(root.workspace.layout.getSnapshot().tabs.map((t) => t.path)).toEqual(['moved/a.md', 'b.md'])
    fs.externalRemove('b.md')
    expect(root.workspace.layout.getSnapshot().tabs.map((t) => t.path)).toEqual(['moved/a.md'])
  })
})

describe('vault listing', () => {
  it('follows changes and ignores hidden files', async () => {
    const root = new Context()
    await root.use(MemoryFileSystem, { 'a.md': '' })
    await root.use(Vault)
    await settle()
    expect(root.vault.files()).toEqual(['a.md'])
    ;(root.fs as MemoryFileSystem).externalWrite('b/c.md', '')
    await settle()
    expect(root.vault.files()).toEqual(['a.md', 'b/c.md'])
  })
})

describe('core contributions', () => {
  it('leave no trace when unloaded', async () => {
    const root = new Context()
    await root.use((ctx: Context) => {
      ctx.use(MemoryFileSystem)
      ctx.use(I18n, { locale: 'en' })
      ctx.use(ViewRegistry)
      ctx.use(Sidebar)
      ctx.use(Vault)
      ctx.use(Workspace, { clientKind: 'test' })
      ctx.use(Dialogs)
      ctx.use(Commands)
      ctx.use(TestVaultOps)
      ctx.use(StubRemote)
    })
    await settle()
    const { before, loaded, after } = await loadAndUnload(root, coreContributions)
    expect(loaded['service:sidebar']).toEqual(['files', 'search', 'backlinks'])
    expect(loaded['service:views']).toEqual(['core.placeholder'])
    expect(after).toEqual(before)
    const commands = await loadAndUnload(root, coreCommands)
    expect(commands.loaded['service:commands']).toContain('app.palette')
    expect(commands.after).toEqual(commands.before)
  })
})

describe('registered views and panels', () => {
  it("render in the registering plugin's context, with its injected services", async () => {
    const root = new Context()
    await root.use((ctx: Context) => {
      ctx.use(ViewRegistry)
      ctx.use(Sidebar)
      ctx.use(I18n, { locale: 'en' })
    })
    const plugin = (ctx: Context) => {
      ctx.views.register(view('md', ['md']))
      ctx.sidebar.register({ id: 'p', title: () => 'P', component: Dummy })
    }
    plugin.inject = ['views', 'sidebar', 'i18n']
    await root.use(plugin)
    expect(() => root.views.resolve('a.md', 'page')!.ctx.i18n.t('x')).not.toThrow()
    expect(() => root.sidebar.panels.getSnapshot()[0]!.ctx.i18n.t('x')).not.toThrow()
  })
})

describe('hotkeys', () => {
  const key = (k: string, mods: Partial<Record<'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey', boolean>> = {}) => ({
    key: k,
    metaKey: false,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    ...mods,
  })

  it('maps Mod to ⌘ on macOS and to Ctrl elsewhere', () => {
    expect(matchesHotkey(key('p', { metaKey: true }), 'Mod+P', true)).toBe(true)
    expect(matchesHotkey(key('p', { ctrlKey: true }), 'Mod+P', true)).toBe(false)
    expect(matchesHotkey(key('p', { ctrlKey: true }), 'Mod+P', false)).toBe(true)
    expect(matchesHotkey(key('P', { metaKey: true, shiftKey: true }), 'Mod+Shift+P', true)).toBe(true)
    expect(matchesHotkey(key('p', { metaKey: true, shiftKey: true }), 'Mod+P', true)).toBe(false)
    expect(hotkeyLabel('Mod+Shift+P', true)).toBe('⌘⇧P')
    expect(hotkeyLabel('Mod+P', false)).toBe('Ctrl+P')
  })
})
