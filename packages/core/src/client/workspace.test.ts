import { describe, expect, it } from 'vitest'
import { Context } from '@topos/cordis'
import { MemoryFileSystem } from '../testing/memory-fs.ts'
import { allTabs, locateTab, rootOf, stacksOf } from './layout/tree.ts'
import { Workspace } from './workspace.ts'
import { Addresses } from './framework/addresses.ts'

async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0))
}

async function setup(files: Record<string, string> = {}) {
  const root = new Context()
  await root.use(MemoryFileSystem, files)
  await root.use(Addresses)
  await root.use(Workspace, { clientKind: 'test', saveDelay: 0 })
  await settle()
  return { root, ws: root.workspace, fs: root.fs as MemoryFileSystem }
}

const stage = (ws: Workspace) => stacksOf(ws.layout.getSnapshot().stage).map((stack) => stack.tabs.map((tab) => tab.address))
const area = (ws: Workspace, id: string) => locateTab(ws.layout.getSnapshot(), id)?.area

describe('workspace', () => {
  it('starts with the file tree and search on the left, the current note on the right, and a new tab in the stage', async () => {
    const { ws } = await setup()
    const layout = ws.layout.getSnapshot()
    expect(stacksOf(layout.docks.left.root).map((s) => s.tabs.map((t) => t.address))).toEqual([['/', 'topos:search']])
    expect(stacksOf(layout.docks.right.root).map((s) => s.tabs.map((t) => t.address))).toEqual([['topos:note']])
    expect(layout.docks.bottom.collapsed).toBe(true)
    expect(stage(ws)).toEqual([['topos:new']])
  })

  it('shows an address in the current tab, and in a new tab when asked', async () => {
    const { ws } = await setup()
    const first = ws.open('a.md')
    expect(ws.open('b.md')).toBe(first)
    expect(stage(ws)).toEqual([['b.md']])
    const second = ws.open('c.md', { newTab: true })
    expect(stage(ws)).toEqual([['b.md', 'c.md']])
    expect(ws.current()?.id).toBe(second)
  })

  it('opens beside the current tab: in a new stack, then in the one already there', async () => {
    const { ws } = await setup()
    ws.open('a.md')
    const first = ws.openBeside('b.md')
    expect(stage(ws)).toEqual([['a.md'], ['b.md']])
    expect(ws.current()?.id).toBe(first)
    const [left] = stacksOf(ws.layout.getSnapshot().stage)
    ws.activate(left!.tabs[0]!.id)
    expect(ws.openBeside('c.md')).toBe(first)
    expect(stage(ws)).toEqual([['a.md'], ['c.md']])
    ws.back(first)
    expect(stage(ws)).toEqual([['a.md'], ['b.md']])
  })

  it('hides side docks a narrow window has no room for, and floats them on request, without changing the layout', async () => {
    const { ws } = await setup()
    ws.setRoom({ left: false, right: false })
    expect(ws.docks.getSnapshot()).toEqual({ left: 'hidden', right: 'hidden' })
    ws.toggleDock('left')
    expect(ws.docks.getSnapshot().left).toBe('float')
    // opening something in the stage puts it away
    ws.open('a.md')
    expect(ws.docks.getSnapshot().left).toBe('hidden')
    // asking for a view in a dock brings that dock out
    ws.show('topos:search')
    expect(ws.docks.getSnapshot().left).toBe('float')
    ws.toggleDock('right')
    expect(ws.docks.getSnapshot()).toEqual({ left: 'hidden', right: 'float' })
    expect(ws.layout.getSnapshot().docks.left.collapsed).toBe(false)
    ws.setRoom({ left: true, right: true })
    expect(ws.docks.getSnapshot()).toEqual({ left: 'open', right: 'open' })
  })

  it('keeps a new tab in a stage with nothing else, and lets what is opened take it over', async () => {
    const { ws } = await setup()
    const id = ws.open('a.md', { newTab: true })
    expect(stage(ws)).toEqual([['a.md']])
    expect(ws.current()?.back).toEqual([])
    ws.close(id)
    expect(stage(ws)).toEqual([['topos:new']])
    // the new tab itself is nothing to reopen
    ws.close(ws.current()!.id)
    ws.reopenClosed()
    expect(stage(ws)).toEqual([['a.md']])
    expect(ws.reopenClosed()).toBe(false)
  })

  it('goes back and forward with the view state of each address', async () => {
    const { ws } = await setup()
    const id = ws.open('a.md')
    ws.setViewState(id, { line: 4 })
    ws.open('b.md')
    expect(ws.viewState(id)).toBeUndefined()
    ws.setViewState(id, { line: 9 })
    ws.back(id)
    expect(ws.current()?.address).toBe('a.md')
    expect(ws.viewState(id)).toEqual({ line: 4 })
    ws.forward(id)
    expect(ws.current()?.address).toBe('b.md')
    expect(ws.viewState(id)).toEqual({ line: 9 })
  })

  it('reopens closed tabs where they were, latest first', async () => {
    const { ws } = await setup()
    ws.open('a.md')
    const b = ws.open('b.md', { newTab: true })
    ws.open('c.md', { newTab: true })
    ws.close(b)
    expect(stage(ws)).toEqual([['a.md', 'c.md']])
    expect(ws.reopenClosed()).toBe(true)
    expect(stage(ws)).toEqual([['a.md', 'b.md', 'c.md']])
    expect(ws.current()?.address).toBe('b.md')
    expect(ws.reopenClosed()).toBe(false)
  })

  it('shows a docked tab by opening its dock, and opens unknown addresses in the stage', async () => {
    const { ws } = await setup()
    const search = ws.show('topos:search')
    expect(area(ws, search)).toBe('left')
    ws.toggleDock('right')
    expect(ws.layout.getSnapshot().docks.right.collapsed).toBe(true)
    ws.show('topos:note')
    expect(ws.layout.getSnapshot().docks.right.collapsed).toBe(false)
    const note = ws.show('a.md')
    expect(area(ws, note)).toBe('stage')
  })

  it('keeps the current tab when a dock tab is focused', async () => {
    const { ws } = await setup()
    const note = ws.open('a.md')
    const search = ws.show('topos:search')
    ws.activate(search)
    expect(ws.current()?.id).toBe(note)
  })

  it('pins a following tab to the current note and lets it follow again', async () => {
    const { ws } = await setup()
    ws.open('学习/间隔重复.md')
    const backlinks = allTabs(ws.layout.getSnapshot()).find(({ tab }) => tab.address === 'topos:note')!.tab.id
    ws.pin(backlinks)
    expect(locateTab(ws.layout.getSnapshot(), backlinks)?.tab.address).toBe('topos:note?of=学习/间隔重复.md')
    ws.unpin(backlinks)
    expect(locateTab(ws.layout.getSnapshot(), backlinks)?.tab.address).toBe('topos:note')
  })

  it('splits and docks tabs by moving them', async () => {
    const { ws } = await setup()
    ws.open('a.md')
    const b = ws.open('b.md', { newTab: true })
    const stack = stacksOf(ws.layout.getSnapshot().stage)[0]!.id
    ws.move(b, { kind: 'split', stack, side: 'right' })
    expect(stage(ws)).toEqual([['a.md'], ['b.md']])
    ws.move(b, { kind: 'edge', edge: 'bottom' })
    expect(stage(ws)).toEqual([['a.md']])
    expect(area(ws, b)).toBe('bottom')
    expect(ws.layout.getSnapshot().docks.bottom.collapsed).toBe(false)
  })

  it('saves the layout and view states, and restores them in a new session', async () => {
    const { ws, fs } = await setup()
    ws.open('a.md')
    const b = ws.open('b.md', { newTab: true })
    ws.setViewState(b, { anchor: 7, scrollTop: 120 })
    ws.setDock('left', { size: 320 })
    await ws.flush()
    await settle()
    const saved = fs.text('.topos/workspace/test.json')!
    expect(saved).toContain('"scrollTop": 120')

    const next = new Context()
    await next.use(MemoryFileSystem, { '.topos/workspace/test.json': saved })
    await next.use(Addresses)
    await next.use(Workspace, { clientKind: 'test' })
    await settle()
    expect(stage(next.workspace)).toEqual([['a.md', 'b.md']])
    expect(next.workspace.current()?.address).toBe('b.md')
    expect(next.workspace.viewState(b)).toEqual({ anchor: 7, scrollTop: 120 })
    expect(next.workspace.layout.getSnapshot().docks.left.size).toBe(320)
  })

  it('starts from the default layout when the saved one is from an older version or malformed', async () => {
    for (const saved of ['{"version":1,"tabs":[],"active":null}', '{"version":2,"stage":{"kind":"stack"}}', 'not json']) {
      const { ws } = await setup({ '.topos/workspace/test.json': saved })
      expect(stage(ws)).toEqual([['topos:new']])
      expect(allTabs(ws.layout.getSnapshot())).toHaveLength(4)
    }
  })

  it('follows renames into tabs, their history and their subjects, and closes tabs of deleted files', async () => {
    const { ws, fs } = await setup({ 'dir/a.md': 'a', 'b.md': 'b' })
    const tab = ws.open('b.md')
    ws.open('dir/a.md')
    ws.open('b.md', { newTab: true })
    const backlinks = allTabs(ws.layout.getSnapshot()).find(({ tab: t }) => t.address === 'topos:note')!.tab.id
    ws.activate(tab)
    ws.pin(backlinks)
    await fs.rename('dir', 'moved')
    const moved = locateTab(ws.layout.getSnapshot(), tab)!.tab
    expect(moved.address).toBe('moved/a.md')
    expect(moved.back.map((e) => e.address)).toEqual(['b.md'])
    expect(locateTab(ws.layout.getSnapshot(), backlinks)?.tab.address).toBe('topos:note?of=moved/a.md')
    fs.externalRemove('b.md')
    expect(stage(ws)).toEqual([['moved/a.md']])
  })

  it('follows renames into the parameters a provider declares as addresses', async () => {
    const { root, ws, fs } = await setup({ 'a.md': 'a', 'b.md': 'b' })
    root.addresses.register({ id: 'diff', scheme: { type: 'diff' }, addressParams: ['a', 'b'], describe: () => () => () => {} })
    const tab = ws.open('topos:diff?a=a.md&b=b.md')
    await fs.rename('a.md', 'c.md')
    expect(locateTab(ws.layout.getSnapshot(), tab)?.tab.address).toBe('topos:diff?a=c.md&b=b.md')
  })

  it('replaces a tab’s address in place, without a step in its history', async () => {
    const { ws } = await setup()
    const tab = ws.open('topos:search')
    ws.replaceAddress(tab, 'topos:search?q=复习')
    const found = locateTab(ws.layout.getSnapshot(), tab)!.tab
    expect(found.address).toBe('topos:search?q=复习')
    expect(found.back).toEqual([])
    expect(ws.findTab((address) => address.startsWith('topos:search?'))?.id).toBe(tab)
  })

  it('shows a page in a dialog with its own history, follows renames into it, and leaves it to go somewhere', async () => {
    const { ws, fs } = await setup({ 'a.md': 'a', 'b.md': 'b' })
    const id = ws.openModal('a.md')
    expect(ws.modal.getSnapshot()?.address).toBe('a.md')
    // a dialog page is not in the layout and is not saved with it
    expect(allTabs(ws.layout.getSnapshot()).some(({ tab }) => tab.id === id)).toBe(false)
    ws.replaceAddress(id, 'b.md')
    expect(ws.modal.getSnapshot()?.address).toBe('b.md')
    await fs.rename('b.md', 'c.md')
    expect(ws.modal.getSnapshot()?.address).toBe('c.md')
    ws.open('a.md')
    expect(ws.modal.getSnapshot()).toBeNull()
    ws.openModal('a.md')
    fs.externalRemove('a.md')
    expect(ws.modal.getSnapshot()).toBeNull()
  })

  it('leaves what has a place of its own to whoever shows it, and no longer keeps the settings in tabs', async () => {
    const { root, ws } = await setup()
    const shown: string[] = []
    root.addresses.register({
      id: 'settings',
      scheme: { type: 'settings' },
      open: (address) => void shown.push(address.scheme === 'topos' ? address.path : ''),
      describe: () => () => {},
    })
    const tab = ws.open('a.md')
    expect(ws.open('topos:settings/ai', { newTab: true })).toBe(tab)
    ws.openBeside('topos:settings')
    expect(shown).toEqual(['ai', ''])
    expect(stage(ws)).toEqual([['a.md']])

    const saved = ws.serialize()
    const [stack] = stacksOf(saved.stage)
    const old = (id: string) => ({ ...stack!.tabs[0]!, id, address: 'topos:settings/ai' })
    const aside = { ...stack!, id: 'aside', active: 'alone', tabs: [old('alone')] }
    const kept = { ...stack!, tabs: [{ ...stack!.tabs[0]!, back: [{ address: 'topos:settings' }] }, old('beside')] }
    ws.restore({
      ...saved,
      stage: { kind: 'split', id: 'split', direction: 'row', sizes: [1, 1], children: [kept, aside] },
      current: 'alone',
    })
    expect(stage(ws)).toEqual([['a.md']])
    expect(ws.current()).toMatchObject({ address: 'a.md', back: [] })
    // nothing else was open
    ws.restore({ ...saved, stage: aside, current: 'alone' })
    expect(stage(ws)).toEqual([['topos:new']])
  })

  it('without tabs, has pages opened elsewhere and lets the saved layout be', async () => {
    const root = new Context()
    const layout = '{"version":3}'
    await root.use(MemoryFileSystem, { '.topos/workspace/desktop.json': layout })
    await root.use(Addresses)
    const opened: string[] = []
    const fiber = root.use(Workspace, { clientKind: 'desktop', saveDelay: 0, openIn: (address) => void opened.push(address) })
    await fiber
    const ws = root.workspace
    expect(ws.tabless).toBe(true)
    ws.openModal('topos:settings')
    ws.open('a.md', { newTab: true })
    expect(opened).toEqual(['a.md'])
    expect(ws.modal.getSnapshot()?.address).toBe('topos:settings')
    ws.setViewState('x', 1)
    await settle()
    expect(new TextDecoder().decode(await root.fs.read('.topos/workspace/desktop.json'))).toBe(layout)
  })

  it('floats a preview, and pins it into the right dock', async () => {
    const { ws } = await setup()
    const float = ws.float('a.md', { x: 10, y: 20 })
    ws.keepFloat(float)
    expect(ws.floats.getSnapshot()).toEqual([{ id: float, address: 'a.md', x: 10, y: 20, kept: true }])
    const tab = ws.pinFloat(float)!
    expect(ws.floats.getSnapshot()).toEqual([])
    expect(area(ws, tab)).toBe('right')
    expect(stacksOf(rootOf(ws.layout.getSnapshot(), 'right'))[0]!.active).toBe(tab)
  })
})
