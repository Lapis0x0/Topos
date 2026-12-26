// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Context } from '@topos/cordis'
import { MemoryFileSystem } from '../../testing/memory-fs.ts'
import { Addresses } from './addresses.ts'
import { Workspace } from '../workspace.ts'
import { Previews, PREVIEW_DELAY } from './previews.ts'

afterEach(() => {
  vi.useRealTimers()
  document.body.innerHTML = ''
})

async function setup() {
  const root = new Context()
  await root.use(MemoryFileSystem, {})
  await root.use(Addresses)
  await root.use(Workspace, { clientKind: 'test' })
  await root.use(Previews)
  return root
}

const hover = (element: Element) => element.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))

describe('hover previews', () => {
  it('float a reference’s address after the pointer rests on it, and ask a source where its elements point, from the page they sit in', async () => {
    const root = await setup()
    document.body.innerHTML = `
      <span data-preview="学习/间隔重复.md">ref</span>
      <section data-view-address="学习/笔记.md"><a class="link" data-to="复习">link</a></section>`
    const seen: (string | undefined)[] = []
    root.previews.register({
      id: 'links',
      selector: '.link',
      resolve: (element, around) => (seen.push(around), `学习/${element.getAttribute('data-to')}.md`),
    })
    const stop = root.previews.attach(document)
    vi.useFakeTimers()
    hover(document.querySelector('[data-preview]')!)
    vi.advanceTimersByTime(PREVIEW_DELAY - 1)
    expect(root.workspace.floats.getSnapshot()).toEqual([])
    vi.advanceTimersByTime(1)
    await vi.waitFor(() => expect(root.workspace.floats.getSnapshot().map((f) => f.address)).toEqual(['学习/间隔重复.md']))
    hover(document.querySelector('.link')!)
    vi.advanceTimersByTime(PREVIEW_DELAY)
    await vi.waitFor(() => expect(root.workspace.floats.getSnapshot().map((f) => f.address)).toContain('学习/复习.md'))
    expect(seen).toEqual(['学习/笔记.md'])
    stop()
  })

  it('do not open for what a changing page puts under a resting pointer', async () => {
    const root = await setup()
    document.body.innerHTML = '<span data-preview="a.md">ref</span>'
    const stop = root.previews.attach(document)
    vi.useFakeTimers()
    const ref = document.querySelector('[data-preview]')!
    const at = { bubbles: true, clientX: 40, clientY: 20 }
    document.body.dispatchEvent(new MouseEvent('mousemove', at))
    ref.dispatchEvent(new MouseEvent('mouseover', at))
    await vi.advanceTimersByTimeAsync(PREVIEW_DELAY * 2)
    expect(root.workspace.floats.getSnapshot()).toEqual([])
    ref.dispatchEvent(new MouseEvent('mouseover', { ...at, clientX: 41 }))
    await vi.advanceTimersByTimeAsync(PREVIEW_DELAY)
    expect(root.workspace.floats.getSnapshot()).toHaveLength(1)
    stop()
  })
})
