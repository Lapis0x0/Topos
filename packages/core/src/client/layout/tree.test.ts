import { describe, expect, it } from 'vitest'
import {
  activateTab,
  allTabs,
  insertTab,
  locateTab,
  moveTab,
  navigateTab,
  MAX_HISTORY,
  normalize,
  removeTab,
  resizeSplit,
  stack,
  stacksOf,
  stepHistory,
  tab,
  type LayoutNode,
  type LayoutState,
} from './tree.ts'

function counter(prefix = 'n') {
  let next = 1
  return () => `${prefix}${next++}`
}

/** A layout with a stage stack `s` holding a, b, c (b current), and a left dock stack `l` holding f. */
function layout(): LayoutState {
  return {
    version: 3,
    stage: stack('s', [tab('a', 'a.md'), tab('b', 'b.md'), tab('c', 'c.md')], 'b'),
    docks: {
      left: { root: stack('l', [tab('f', '/')]), size: 260, collapsed: false },
      right: { root: stack('r'), size: 300, collapsed: false },
      bottom: { root: stack('d'), size: 200, collapsed: true },
    },
    current: 'b',
    focused: 's',
  }
}

/** The tree as nested ids and tab addresses, for comparing shapes. */
function shape(node: LayoutNode): unknown {
  return node.kind === 'stack' ? node.tabs.map((t) => t.address) : { [node.direction]: node.children.map(shape) }
}

describe('layout tree', () => {
  it('makes the focused stage tab current, but not a dock tab', () => {
    let next = activateTab(layout(), 'c')
    expect(next).toMatchObject({ current: 'c', focused: 's' })
    next = activateTab(next, 'f')
    expect(next).toMatchObject({ current: 'c', focused: 'l' })
  })

  it('leaves the layout alone when the tab is already the focused one', () => {
    const before = layout()
    expect(activateTab(before, 'b')).toBe(before)
  })

  it('inserts and shows a tab at a position', () => {
    const next = insertTab(layout(), 's', tab('n', 'n.md'), 1)
    expect(shape(next.stage)).toEqual(['a.md', 'n.md', 'b.md', 'c.md'])
    expect(next.current).toBe('n')
  })

  it('closes a tab and shows its neighbour', () => {
    const next = removeTab(layout(), 'b', counter())
    expect(shape(next.stage)).toEqual(['a.md', 'c.md'])
    expect((next.stage as ReturnType<typeof stack>).active).toBe('c')
    expect(next.current).toBe('c')
  })

  it('keeps an empty stage when the last tab closes', () => {
    let next = layout()
    for (const id of ['a', 'b', 'c']) next = removeTab(next, id, counter())
    expect(next.stage).toMatchObject({ kind: 'stack', tabs: [], active: null })
    expect(next.current).toBeNull()
  })

  it('splits a stack when a tab is dropped beside it, and joins it back when the split empties', () => {
    const ids = counter()
    let next = moveTab(layout(), 'c', { kind: 'split', stack: 's', side: 'right' }, ids)
    expect(shape(next.stage)).toEqual({ row: [['a.md', 'b.md'], ['c.md']] })
    expect(next.current).toBe('c')
    const right = stacksOf(next.stage)[1]!
    next = moveTab(next, 'a', { kind: 'split', stack: right.id, side: 'bottom' }, ids)
    expect(shape(next.stage)).toEqual({ row: [['b.md'], { column: [['c.md'], ['a.md']] }] })
    next = moveTab(next, 'a', { kind: 'stack', stack: 's' }, ids)
    next = moveTab(next, 'c', { kind: 'stack', stack: 's', index: 0 }, ids)
    expect(shape(next.stage)).toEqual(['c.md', 'b.md', 'a.md'])
  })

  it('merges a split into a parent split of the same direction', () => {
    const ids = counter()
    let next = moveTab(layout(), 'c', { kind: 'split', stack: 's', side: 'right' }, ids)
    next = moveTab(next, 'b', { kind: 'split', stack: 's', side: 'right' }, ids)
    expect(shape(next.stage)).toEqual({ row: [['a.md'], ['b.md'], ['c.md']] })
    expect(next.stage.kind === 'split' && next.stage.sizes).toEqual([0.5, 0.5, 1])
  })

  it('reorders within a stack counting the dragged tab once', () => {
    const next = moveTab(layout(), 'a', { kind: 'stack', stack: 's', index: 2 }, counter())
    expect(shape(next.stage)).toEqual(['b.md', 'a.md', 'c.md'])
  })

  it('docks a tab to an edge, opening a collapsed dock', () => {
    const next = moveTab(layout(), 'b', { kind: 'edge', edge: 'bottom' }, counter())
    expect(shape(next.docks.bottom.root)).toEqual(['b.md'])
    expect(next.docks.bottom.collapsed).toBe(false)
    // the current tab left the stage, so the one shown there now is current
    expect(next.current).toBe('c')
    expect(locateTab(next, 'b')?.area).toBe('bottom')
  })

  it('ignores drops on stacks that do not exist', () => {
    const before = layout()
    expect(moveTab(before, 'a', { kind: 'stack', stack: 'nope' }, counter())).toBe(before)
    expect(moveTab(before, 'a', { kind: 'split', stack: 'nope', side: 'left' }, counter())).toBe(before)
  })

  it('resizes only with one positive size per child', () => {
    let next = moveTab(layout(), 'c', { kind: 'split', stack: 's', side: 'right' }, counter('x'))
    const id = next.stage.kind === 'split' ? next.stage.id : ''
    next = resizeSplit(next, id, [2, 1])
    expect(next.stage.kind === 'split' && next.stage.sizes).toEqual([2, 1])
    expect(resizeSplit(next, id, [1])).toBe(next)
    expect(resizeSplit(next, id, [0, 1])).toBe(next)
  })

  it('normalizes a tree that lost all its tabs to one empty stack', () => {
    const tree: LayoutNode = { kind: 'split', id: 'x', direction: 'row', children: [stack('p'), stack('q')], sizes: [1, 1] }
    expect(normalize(tree, counter('e'))).toEqual(stack('e1'))
  })

  it('lists every tab with its area', () => {
    expect(allTabs(layout()).map(({ area, tab }) => `${area}:${tab.id}`)).toEqual(['stage:a', 'stage:b', 'stage:c', 'left:f'])
  })
})

describe('tab history', () => {
  it('goes back and forward, carrying the view state of each entry', () => {
    let t = navigateTab(tab('t', 'a.md'), 'b.md', { line: 3 })
    t = navigateTab(t, 'c.md', { line: 9 })
    expect(t).toMatchObject({ address: 'c.md', visit: 2 })
    const back = stepHistory(t, -1, { line: 1 })!
    expect(back.tab.address).toBe('b.md')
    expect(back.state).toEqual({ line: 9 })
    const forward = stepHistory(back.tab, 1, { line: 4 })!
    expect(forward.tab.address).toBe('c.md')
    expect(forward.state).toEqual({ line: 1 })
    expect(stepHistory(forward.tab, 1, undefined)).toBeUndefined()
  })

  it('clears the forward history on a new navigation, and ignores navigating to the same address', () => {
    const t = navigateTab(navigateTab(tab('t', 'a.md'), 'b.md', undefined), 'c.md', undefined)
    const back = stepHistory(t, -1, undefined)!.tab
    expect(navigateTab(back, 'd.md', undefined).forward).toEqual([])
    expect(navigateTab(back, 'b.md', undefined)).toBe(back)
    // history keeps the latest steps only
    let long = tab('t', 'n0.md')
    for (let i = 1; i <= MAX_HISTORY + 5; i++) long = navigateTab(long, `n${i}.md`, undefined)
    expect(long.back).toHaveLength(MAX_HISTORY)
    expect(long.back[0]!.address).toBe('n5.md')
  })
})
