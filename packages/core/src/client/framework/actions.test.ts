import { describe, expect, it, vi } from 'vitest'
import { Context } from '@topos/cordis'
import { I18n } from '../i18n.ts'
import { Vault } from '../vault.ts'
import { Workspace } from '../workspace.ts'
import { Dialogs } from '../dialogs.ts'
import { coreActions } from '../file-actions.ts'
import { VaultOps } from '../../shared/index.ts'
import { MemoryFileSystem } from '../../testing/memory-fs.ts'
import { Actions, type Action } from './actions.ts'

const action = (id: string, extra: Partial<Action> = {}): Action => ({ id, title: () => id, group: 'edit', run: () => {}, ...extra })

async function actions() {
  const root = new Context()
  await root.use(Actions)
  return root
}

function keydown(key: string, mods: Partial<Pick<KeyboardEvent, 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey'>> = {}) {
  return {
    key,
    metaKey: false,
    ctrlKey: true,
    shiftKey: false,
    altKey: false,
    ...mods,
    preventDefault: vi.fn(),
    stopPropagation: vi.fn(),
  } as unknown as KeyboardEvent
}

describe('action registry', () => {
  it('offers an action where its patterns match, once or for several targets', async () => {
    const root = await actions()
    root.actions.register(action('rename', { patterns: [{ file: '*' }] }))
    root.actions.register(action('delete', { patterns: [{ file: '*' }, { folder: true }], multiple: true, group: 'danger' }))
    root.actions.register(action('new-note'))
    expect(root.actions.forTargets(['a.md']).map((a) => a.id)).toEqual(['rename', 'delete'])
    expect(root.actions.forTargets(['a.md', 'b.md']).map((a) => a.id)).toEqual(['delete'])
    expect(root.actions.forTargets(['dir/']).map((a) => a.id)).toEqual(['delete'])
    expect(root.actions.forTargets(['topos:search']).map((a) => a.id)).toEqual([])
  })

  it('orders menus open, edit, organize, share, danger', async () => {
    const root = await actions()
    const patterns = [{ file: '*' }] as const
    for (const group of ['danger', 'share', 'organize', 'edit', 'open'] as const) root.actions.register(action(group, { group, patterns }))
    expect(root.actions.forTargets(['a.md']).map((a) => a.id)).toEqual(['open', 'edit', 'organize', 'share', 'danger'])
  })

  it('fills the palette with global actions and those for the current address', async () => {
    const root = await actions()
    root.actions.register(action('global'))
    root.actions.register(action('file', { patterns: [{ file: ['md'] }] }))
    root.actions.register(action('unavailable', { available: () => false }))
    expect(root.actions.forPalette('a.md').map(({ action: a, run }) => [a.id, run.targets])).toEqual([
      ['global', []],
      ['file', ['a.md']],
    ])
    expect(root.actions.forPalette(undefined).map(({ action: a }) => a.id)).toEqual(['global'])
  })

  it('puts header actions with icons on matching pages', async () => {
    const root = await actions()
    root.actions.register(action('move', { patterns: [{ file: '*' }], header: true, icon: 'move' }))
    root.actions.register(action('no-icon', { patterns: [{ file: '*' }], header: true }))
    expect(root.actions.forHeader('a.md').map((a) => a.id)).toEqual(['move'])
    expect(root.actions.forHeader('topos:search')).toEqual([])
  })

  it('offers drop actions for what is dragged onto where', async () => {
    const root = await actions()
    const run = vi.fn()
    root.actions.register(
      action('move', { patterns: [{ file: '*' }], multiple: true, drop: { onto: [{ folder: true }], title: () => 'here' }, run }),
    )
    expect(root.actions.forDrop(['a.md', 'b.md'], 'dir/').map((a) => a.id)).toEqual(['move'])
    expect(root.actions.forDrop(['a.md'], 'c.md')).toEqual([])
    expect(root.actions.forDrop(['dir/'], 'other/')).toEqual([])
    expect(root.actions.run('move', { targets: ['a.md'], destination: 'dir/' })).toBe(true)
    await Promise.resolve()
    expect(run).toHaveBeenCalledWith({ targets: ['a.md'], destination: 'dir/' })
  })

  it('runs the first action bound to a key, on the current address when it takes one', async () => {
    const root = await actions()
    const first = vi.fn()
    const later = vi.fn()
    const rename = vi.fn()
    root.actions.register(action('first', { hotkey: 'Ctrl+K', run: first }))
    root.actions.register(action('later', { hotkey: 'ctrl+k', run: later }))
    root.actions.register(action('rename', { hotkey: 'F2', patterns: [{ file: '*' }], run: rename }))
    expect(root.actions.handleKey(keydown('k'), undefined)).toBe(true)
    expect(root.actions.handleKey(keydown('F2', { ctrlKey: false }), undefined)).toBe(false)
    expect(root.actions.handleKey(keydown('F2', { ctrlKey: false }), 'a.md')).toBe(true)
    await Promise.resolve()
    expect(first).toHaveBeenCalled()
    expect(later).not.toHaveBeenCalled()
    expect(rename).toHaveBeenCalledWith({ targets: ['a.md'] })
    expect(root.actions.conflicts()).toEqual([{ hotkey: 'ctrl+k', kept: 'first', lost: 'later' }])
  })

  it('lets the person rebind or remove a hotkey', async () => {
    const root = await actions()
    root.actions.register(action('a', { hotkey: 'Ctrl+K' }))
    root.actions.register(action('b', { hotkey: 'Ctrl+K' }))
    root.actions.overrides.set({ a: 'Ctrl+J' })
    expect(root.actions.conflicts()).toEqual([])
    root.actions.overrides.set({ a: null, b: null })
    expect(root.actions.hotkeyOf(root.actions.get('a')!)).toBeUndefined()
  })

  it('refuses two actions with one id', async () => {
    const root = await actions()
    root.actions.register(action('a'))
    expect(() => root.actions.register(action('a'))).toThrow(/already registered/)
  })
})

class TestVaultOps extends VaultOps {
  async rename() {
    return { updated: [] }
  }
}

describe('first-party actions', () => {
  it('bind no hotkey twice', async () => {
    const root = new Context()
    await root.use((ctx: Context) => {
      ctx.use(MemoryFileSystem)
      ctx.use(I18n, { locale: 'en' })
      ctx.use(Vault)
      ctx.use(Workspace, { clientKind: 'test' })
      ctx.use(Dialogs)
      ctx.use(Actions)
      ctx.use(TestVaultOps)
    })
    for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0))
    await root.use(coreActions)
    expect(root.actions.list.getSnapshot().length).toBeGreaterThan(10)
    expect(root.actions.conflicts()).toEqual([])
  })
})
