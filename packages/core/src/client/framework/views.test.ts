import { describe, expect, it } from 'vitest'
import { Context } from '@topos/cordis'
import { parseAddress } from '../../shared/index.ts'
import { loadAndUnload } from '../../testing/lifecycle.ts'
import { openWithKey, Views, type ViewDefinition } from './views.ts'

const Dummy = () => null
const view = (id: string, patterns: ViewDefinition['patterns'], extra: Partial<ViewDefinition> = {}): ViewDefinition =>
  ({ id, title: () => id, patterns, scale: 'page', component: Dummy, ...extra }) as ViewDefinition

async function views() {
  const root = new Context()
  await root.use(Views)
  return root
}

describe('view registry', () => {
  it('prefers a dedicated view to a fallback, and a narrower pattern to a wider one', async () => {
    const root = await views()
    root.views.register(view('any-file', [{ file: '*' }], { fallback: true }))
    root.views.register(view('text', [{ file: '*' }]))
    root.views.register(view('md', [{ file: ['md'] }]))
    expect(root.views.resolve('a/b.MD', 'page')?.id).toBe('md')
    expect(root.views.resolve('x.png', 'page')?.id).toBe('text')
    expect(root.views.candidates('a.md', 'page').map((v) => v.id)).toEqual(['md', 'text', 'any-file'])
  })

  it('lets the latest of equally good views win', async () => {
    const root = await views()
    root.views.register(view('first', [{ file: ['md'] }]))
    root.views.register(view('second', [{ file: ['md'] }]))
    expect(root.views.resolve('a.md', 'page')?.id).toBe('second')
  })

  it('takes the person’s choice when that view can show the address', async () => {
    const root = await views()
    root.views.register(view('md', [{ file: ['md'] }]))
    root.views.register(view('plain', [{ file: '*' }]))
    expect(root.views.resolve('a.md', 'page', 'plain')?.id).toBe('plain')
    expect(root.views.resolve('a.md', 'page', 'gone')?.id).toBe('md')
  })

  it('matches folders, topos: types, and headings as their file', async () => {
    const root = await views()
    root.views.register(view('folder', [{ folder: true }]))
    root.views.register(view('search', [{ topos: 'search' }]))
    root.views.register(view('md', [{ file: ['md'] }]))
    expect(root.views.resolve('学习/', 'page')?.id).toBe('folder')
    expect(root.views.resolve('/', 'page')?.id).toBe('folder')
    expect(root.views.resolve('topos:search?q=x', 'page')?.id).toBe('search')
    expect(root.views.resolve('topos:tags', 'page')).toBeUndefined()
    expect(root.views.resolve('a.md#标题', 'page')?.id).toBe('md')
  })

  it('keeps pages and cards apart', async () => {
    const root = await views()
    root.views.register(view('md.page', [{ file: ['md'] }]))
    expect(root.views.resolve('a.md', 'card')).toBeUndefined()
  })

  it('refuses a second view with the same id', async () => {
    const root = await views()
    root.views.register(view('md', [{ file: ['md'] }]))
    expect(() => root.views.register(view('md', [{ file: ['md'] }]))).toThrow(/already registered/)
  })

  it("drops a plugin's views when the plugin unloads", async () => {
    const root = await views()
    const plugin = (ctx: Context) => {
      ctx.views.register(view('md', [{ file: ['md'] }]))
    }
    plugin.inject = ['views']
    const { before, loaded, after } = await loadAndUnload(root, plugin)
    expect(loaded['service:views']).toEqual(['md'])
    expect(after).toEqual(before)
    expect(root.views.resolve('a.md', 'page')).toBeUndefined()
  })

  it('remembers the choice of view per kind of address', () => {
    expect(openWithKey(parseAddress('a/b.PDF'))).toBe('file:pdf')
    expect(openWithKey(parseAddress('a.md#标题'))).toBe('file:md')
    expect(openWithKey(parseAddress('学习/'))).toBe('folder')
    expect(openWithKey(parseAddress('topos:search?q=x'))).toBe('topos:search')
  })
})
