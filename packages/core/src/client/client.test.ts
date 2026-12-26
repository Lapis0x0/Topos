import { describe, expect, it } from 'vitest'
import { Context, Service } from '@topos/cordis'
import { I18n, translate } from './i18n.ts'
import { Views, type ViewDefinition } from './framework/views.ts'
import { Vault } from './vault.ts'
import { Workspace } from './workspace.ts'
import { Addresses } from './framework/addresses.ts'
import { Actions, Dialogs, FileUndo, Notifications, coreActions, coreContributions, matchesHotkey, hotkeyLabel } from './index.ts'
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
const view = (id: string): ViewDefinition => ({ id, title: () => id, patterns: [{ file: ['md'] }], scale: 'page', component: Dummy })

async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0))
}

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
      ctx.use(Views)
      ctx.use(Addresses)
      ctx.use(Vault)
      ctx.use(Workspace, { clientKind: 'test' })
      ctx.use(Dialogs)
      ctx.use(Notifications)
      ctx.use(FileUndo)
      ctx.use(Actions)
      ctx.use(TestVaultOps)
      ctx.use(StubRemote)
    })
    await settle()
    const { before, loaded, after } = await loadAndUnload(root, coreContributions)
    expect(loaded['service:views']).toEqual([
      'core.search',
      'core.new',
      'core.note',
      'core.backlinks',
      'core.outline',
      'core.files',
      'core.image',
    ])
    expect(loaded['service:addresses']).toEqual({
      providers: ['core.search', 'core.new', 'core.note', 'core.backlinks', 'core.outline'],
      fileTypes: [],
    })
    expect(after).toEqual(before)
    const actions = await loadAndUnload(root, coreActions)
    expect(actions.loaded['service:actions']).toContain('app.palette')
    expect(actions.after).toEqual(actions.before)
  })
})

describe('registered views', () => {
  it("render in the registering plugin's context, with its injected services", async () => {
    const root = new Context()
    await root.use((ctx: Context) => {
      ctx.use(Views)
      ctx.use(I18n, { locale: 'en' })
    })
    const plugin = (ctx: Context) => {
      ctx.views.register(view('md'))
    }
    plugin.inject = ['views', 'i18n']
    await root.use(plugin)
    expect(() => root.views.resolve('a.md', 'page')!.ctx.i18n.t('x')).not.toThrow()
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
    // ⌥ changes the character on macOS, not the physical key
    expect(matchesHotkey({ ...key('˚', { altKey: true }), code: 'KeyK' }, 'Alt+K', true)).toBe(true)
    expect(hotkeyLabel('Mod+Shift+P', true)).toBe('⌘⇧P')
    expect(hotkeyLabel('Mod+P', false)).toBe('Ctrl+P')
  })
})
