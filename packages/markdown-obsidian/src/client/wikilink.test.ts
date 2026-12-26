import { describe, expect, it } from 'vitest'
import { EditorSelection, type EditorState } from '@codemirror/state'
import { ensureSyntaxTree } from '@codemirror/language'
import { CompletionContext } from '@codemirror/autocomplete'
import { Context, Service } from '@topos/cordis'
import { createEditorState } from '@topos/markdown-editor'
import { Addresses, I18n, LinkResolver, Vault, Views, Workspace, type LinkTarget } from '@topos/core/client'
import { MemoryFileSystem, loadAndUnload } from '@topos/core/testing'
import { MarkdownService } from '@topos/markdown/client'
import { findWikilinks, followWikilink, linktextFor, wikilinkCompletion, wikilinkDecorations, wikilinks, wikilinkSyntax } from './index.ts'
import { resolveLinkpath, splitLinktext } from '@topos/core/client'

async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0))
}

class MemoryLinks extends LinkResolver {
  static inject = ['vault']
  async resolve(link: string, sourcePath: string): Promise<LinkTarget | null> {
    const { linkpath, subpath } = splitLinktext(link)
    const path = resolveLinkpath(linkpath, sourcePath, this.ctx.vault.files())
    return path ? { path, subpath } : null
  }
}

/** The RPC client, as far as these tests reach it: one note has an alias and two headings. */
class StubRemote extends Service {
  constructor(ctx: Context) {
    super(ctx, 'remote')
  }

  service() {
    return {
      get: async (path: string) =>
        path === 'b/Beta.md'
          ? {
              headings: [
                { text: 'One', level: 1, from: 0 },
                { text: 'C# | more', level: 2, from: 9 },
              ],
              blocks: [],
            }
          : null,
      aliases: async () => [{ path: 'b/Beta.md', aliases: ['Second letter'] }],
    }
  }
}

async function app(files: Record<string, string>) {
  const root = new Context()
  await root.use((ctx: Context) => {
    ctx.use(MemoryFileSystem, files)
    ctx.use(I18n, { locale: 'en' })
    ctx.use(Vault)
    ctx.use(MemoryLinks)
    ctx.use(Addresses)
    ctx.use(Workspace, { clientKind: 'test' })
    ctx.use(Views)
    ctx.use(MarkdownService)
    ctx.use(StubRemote)
  })
  await settle()
  return root
}

function stateWith(ctx: Context, doc: string, cursor = 0, mode: 'live' | 'source' = 'live'): EditorState {
  const state = createEditorState({ doc, docPath: '/note.md', mode, syntax: [wikilinkSyntax(ctx)], selection: { anchor: cursor } })
  ensureSyntaxTree(state, state.doc.length, 5000)
  return state
}

describe('wikilink parsing', () => {
  it('finds targets and aliases', async () => {
    const root = await app({})
    const state = stateWith(root, 'See [[Target]] and [[dir/Other#H|shown]], not [[]] or [[a\nb]].')
    expect(findWikilinks(state).map((l) => [l.target, l.aliasFrom >= 0])).toEqual([
      ['Target', false],
      ['dir/Other#H', true],
    ])
  })

  it('does not parse inside code', async () => {
    const root = await app({})
    expect(findWikilinks(stateWith(root, '`[[x]]`\n\n```\n[[y]]\n```\n'))).toEqual([])
  })

  it('needs the plugin: without it, the text is plain', () => {
    const state = createEditorState({ doc: '[[x]]' })
    ensureSyntaxTree(state, state.doc.length, 5000)
    expect(findWikilinks(state)).toEqual([])
  })
})

describe('wikilink live preview', () => {
  const ranges = (state: EditorState) => {
    const out: [number, number, string][] = []
    wikilinkDecorations(state, [{ from: 0, to: state.doc.length }]).between(0, state.doc.length, (from, to, d) => {
      out.push([from, to, d.spec.class ?? 'hidden'])
    })
    return out
  }

  it('hides brackets away from the caret, and the target when there is an alias', async () => {
    const root = await app({})
    const doc = 'x [[T]] [[U|alias]]'
    expect(ranges(stateWith(root, doc, 0))).toEqual([
      [2, 4, 'hidden'],
      [4, 5, 'topos-wikilink'],
      [5, 7, 'hidden'],
      [8, 12, 'hidden'],
      [12, 17, 'topos-wikilink'],
      [17, 19, 'hidden'],
    ])
  })

  it('shows the source of the link the caret is in, and everywhere in source mode', async () => {
    const root = await app({})
    const doc = 'x [[T]] [[U|alias]]'
    expect(ranges(stateWith(root, doc, 5))[0]).toEqual([2, 7, 'topos-wikilink'])
    const editingSecond = stateWith(root, doc, 0).update({ selection: EditorSelection.cursor(14) }).state
    expect(ranges(editingSecond).at(-1)).toEqual([8, 19, 'topos-wikilink'])
    expect(ranges(stateWith(root, doc, 0, 'source'))).toEqual([
      [2, 7, 'topos-wikilink'],
      [8, 19, 'topos-wikilink'],
    ])
  })
})

describe('following and completing wikilinks', () => {
  it('opens the resolved file, or creates the note when nothing matches', async () => {
    const root = await app({ 'notes/Target.md': '# T' })
    await followWikilink(root, 'Target#Heading', 'note.md')
    expect(root.workspace.current()?.address).toBe('notes/Target.md')
    await followWikilink(root, 'Brand new', 'note.md')
    expect(root.workspace.current()?.address).toBe('Brand new.md')
    expect((root.fs as MemoryFileSystem).text('Brand new.md')).toBe('')
  })

  it('offers the shortest unique link text', async () => {
    expect(linktextFor('a/X.md', ['a/X.md', 'b/Y.md'])).toBe('X')
    expect(linktextFor('a/X.md', ['a/X.md', 'b/X.md'])).toBe('a/X')
    expect(linktextFor('img/cat.png', ['img/cat.png'])).toBe('cat.png')
  })

  it('completes after [[', async () => {
    const root = await app({ 'a/Alpha.md': '', 'b/Beta.md': '', 'note.md': '' })
    const state = stateWith(root, 'go [[Al', 7)
    const result = await wikilinkCompletion(root)(new CompletionContext(state, 7, true))
    expect(result?.from).toBe(5)
    expect(result?.options.map((o) => o.label)).toEqual(['Alpha', 'Beta', 'Second letter'])
    expect(await wikilinkCompletion(root)(new CompletionContext(stateWith(root, 'no link', 7), 7, true))).toBeNull()
  })

  it('completes the headings of a note after its name and #', async () => {
    const root = await app({ 'a/Alpha.md': '', 'b/Beta.md': '', 'note.md': '' })
    const result = await wikilinkCompletion(root)(new CompletionContext(stateWith(root, 'go [[Beta#', 10), 10, true))
    expect(result?.from).toBe(10)
    expect(result?.options.map((o) => o.label)).toEqual(['One', 'C# | more'])
    expect(await wikilinkCompletion(root)(new CompletionContext(stateWith(root, 'go [[Alpha#', 11), 11, true))).toBeNull()
  })
})

describe('wikilink plugin lifecycle', () => {
  it('registers its syntax and removes it when unloaded', async () => {
    const root = await app({})
    const { before, loaded, after } = await loadAndUnload(root, wikilinks)
    expect(loaded['service:markdown']).toEqual(['obsidian.wikilink', 'post:obsidian.embeds'])
    expect(after).toEqual(before)
    expect(root.markdown.syntaxes.getSnapshot()).toEqual([])
  })
})
