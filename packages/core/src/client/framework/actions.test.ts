import { describe, expect, it, vi } from 'vitest'
import { Context, Service } from '@topos/cordis'
import { I18n } from '../i18n.ts'
import { Vault } from '../vault.ts'
import { Workspace } from '../workspace.ts'
import { Dialogs } from '../dialogs.ts'
import { coreActions } from '../file-actions.ts'
import { FileUndo } from '../file-undo.ts'
import { Notifications } from '../notifications.ts'
import { Config } from '../config.ts'
import { Settings } from '../settings.ts'
import { PluginManager } from '../plugins.ts'
import { coreSettings } from '../index.ts'
import { Addresses } from './addresses.ts'
import { Views } from './views.ts'
import { VaultOps } from '../../shared/index.ts'
import { MemoryFileSystem } from '../../testing/memory-fs.ts'
import { Actions, type Action } from './actions.ts'

const action = (id: string, extra: Partial<Action> = {}): Action => ({ id, title: () => id, group: 'edit', run: () => {}, ...extra })

async function actions() {
  const root = new Context()
  await root.use(Actions)
  return root
}

function keydown(
  key: string,
  mods: Partial<Pick<KeyboardEvent, 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey' | 'defaultPrevented'>> = {},
  target: Element | null = null,
) {
  return {
    key,
    target,
    metaKey: false,
    ctrlKey: true,
    shiftKey: false,
    altKey: false,
    defaultPrevented: false,
    ...mods,
    preventDefault: vi.fn(),
    stopPropagation: vi.fn(),
  } as unknown as KeyboardEvent
}

/** A stand-in DOM element: a parent link and `closest` for the editable check. */
function element(parent: Element | null = null, editable = false): Element {
  return { parentElement: parent, closest: () => (editable ? {} : null) } as unknown as Element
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
    expect(root.actions.forPalette([{ level: 3, targets: ['a.md'] }]).map(({ action: a, run }) => [a.id, run.targets])).toEqual([
      ['global', []],
      ['file', ['a.md']],
    ])
    expect(root.actions.forPalette([]).map(({ action: a }) => a.id)).toEqual(['global'])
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
    // a plain key never falls back to the current stage tab
    expect(root.actions.handleKey(keydown('F2', { ctrlKey: false }), 'a.md')).toBe(false)
    const page = element()
    root.actions.publishTargets(page, () => ['b.md'], 2)
    expect(root.actions.handleKey(keydown('F2', { ctrlKey: false }, element(page)), 'a.md')).toBe(true)
    await Promise.resolve()
    expect(first).toHaveBeenCalled()
    expect(later).not.toHaveBeenCalled()
    expect(rename).toHaveBeenCalledWith({ targets: ['b.md'] })
    expect(root.actions.conflicts()).toEqual([{ hotkey: 'ctrl+k', kept: 'first', lost: 'later' }])
  })

  it('takes targets from the focus outwards: a selection, then the page, then the current stage tab', async () => {
    const root = await actions()
    const page = element()
    const tree = element(page)
    const row = element(tree)
    root.actions.publishTargets(page, () => ['/'], 2)
    let selection: string[] = ['a.md', 'b.md']
    root.actions.publishTargets(tree, () => selection)
    expect(root.actions.chainAt(row, 'note.md')).toEqual([
      { level: 1, targets: ['a.md', 'b.md'] },
      { level: 2, targets: ['/'] },
      { level: 3, targets: ['note.md'] },
    ])
    selection = []
    expect(root.actions.chainAt(row, undefined)).toEqual([{ level: 2, targets: ['/'] }])
    selection = ['a.md', 'b.md']
    const chain = root.actions.chainAt(row, 'note.md')
    // a single-target action skips the two-file selection and the folder page, reaching the current tab
    expect(root.actions.resolve(action('one', { patterns: [{ file: '*' }] }), chain)).toEqual({ targets: ['note.md'] })
    expect(root.actions.resolve(action('folder', { patterns: [{ folder: true }] }), chain)).toEqual({ targets: ['/'] })
  })

  it('leaves keys to the focused view and to editable elements', async () => {
    const root = await actions()
    root.actions.register(action('bold-ish', { hotkey: 'Ctrl+B' }))
    root.actions.register(action('tool', { hotkey: 'V', patterns: [{ file: ['board'] }] }))
    root.actions.register(action('palette', { hotkey: 'Ctrl+P', preempt: true }))
    expect(root.actions.handleKey(keydown('b', { defaultPrevented: true }), undefined)).toBe(false)
    expect(root.actions.handleKey(keydown('p'), undefined, 'after')).toBe(false)
    expect(root.actions.handleKey(keydown('p'), undefined, 'preempt')).toBe(true)
    const board = element()
    root.actions.publishTargets(board, () => ['a.board'], 2)
    expect(root.actions.handleKey(keydown('v', { ctrlKey: false }, element(board, true)), undefined)).toBe(false)
    expect(root.actions.handleKey(keydown('v', { ctrlKey: false }, element(board)), undefined)).toBe(true)
  })

  it('reports conflicts only where both actions could apply', async () => {
    const root = await actions()
    root.actions.register(action('md', { hotkey: 'Ctrl+E', patterns: [{ file: ['md'] }] }))
    root.actions.register(action('board', { hotkey: 'Ctrl+E', patterns: [{ file: ['board'] }] }))
    root.actions.register(action('any', { hotkey: 'Ctrl+E', patterns: [{ file: '*' }] }))
    expect(root.actions.conflicts().map((c) => c.lost)).toEqual(['any'])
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

/** Stands in for the RPC client, which these actions only need when run. */
class StubRemote extends Service {
  constructor(ctx: Context) {
    super(ctx, 'remote')
  }
}

describe('first-party actions', () => {
  it('bind no hotkey twice where both could apply', async () => {
    const root = new Context()
    await root.use((ctx: Context) => {
      ctx.use(MemoryFileSystem)
      ctx.use(I18n, { locale: 'en' })
      ctx.use(Vault)
      ctx.use(Workspace, { clientKind: 'test' })
      ctx.use(Dialogs)
      ctx.use(Notifications)
      ctx.use(FileUndo)
      ctx.use(StubRemote)
      ctx.use(Actions)
      ctx.use(TestVaultOps)
      ctx.use(Addresses)
      ctx.use(Views)
      ctx.use(Config)
      ctx.use(Settings)
      ctx.use(PluginManager, { catalog: [] })
    })
    for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0))
    // every first-party plugin that registers actions
    await root.use(coreActions)
    await root.use(coreSettings)
    expect(root.actions.get('app.settings')).toBeDefined()
    expect(root.actions.list.getSnapshot().length).toBeGreaterThan(10)
    expect(root.actions.conflicts()).toEqual([])
  })
})

describe("a view's own menu", () => {
  it('opens on entries instead of targets, and closes like any other', async () => {
    const root = await actions()
    const entries = [{ id: 'fold', label: 'Fold', run: () => {} }]
    const at = { target: null, clientX: 3, clientY: 4 }
    root.actions.showEntries('Card', entries, at)
    expect(root.actions.menu.getSnapshot()).toEqual({ label: 'Card', entries, at, id: 1 })
    root.actions.closeMenu()
    expect(root.actions.menu.getSnapshot()).toBeNull()
  })
})
