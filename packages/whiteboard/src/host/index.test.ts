import { describe, expect, it } from 'vitest'
import { Context } from '@topos/cordis'
import { HostLinkResolver, MetadataIndex, VaultOperations } from '@topos/core/host'
import { MemoryFileSystem, loadAndUnload } from '@topos/core/testing'
import { markdownHost } from '@topos/markdown/host'
import { obsidianSyntaxHost } from '@topos/markdown-obsidian/host'
import { boardText, nodeAtLine, rewriteBoardText } from '../domain/boardText.ts'
import { whiteboardMetadata } from './metadata.ts'

const BOARD = {
  version: 1,
  camera: { x: 0, y: 0, scale: 1 },
  nodes: [
    { id: 'a', type: 'text', x: 0, y: 0, w: 1, h: 1, text: 'See [[Target]]\nand #idea' },
    { id: 'b', type: 'file', x: 0, y: 0, w: 1, h: 1, file: 'notes/Target.md', startLine: 3, madeUp: { by: 'another version' } },
    { id: 'c', type: 'file', x: 0, y: 0, w: 1, h: 1, file: 'pic.png' },
    { id: 'd', type: 'group', x: 0, y: 0, w: 1, h: 1, label: 'Pile', members: ['a'] },
  ],
  edges: [],
  later: true,
}

async function host(files: Record<string, string>) {
  const root = new Context()
  await root.use((ctx: Context) => {
    ctx.use(MemoryFileSystem, files)
    ctx.use(MetadataIndex, { cache: false })
    ctx.use(HostLinkResolver)
    ctx.use(VaultOperations)
    ctx.use(markdownHost)
    ctx.use(obsidianSyntaxHost)
  })
  for (let i = 0; i < 200 && !root.get('vaultOps', false); i++) await new Promise((done) => setTimeout(done, 5))
  await new Promise((done) => setTimeout(done, 20))
  return root
}

const VAULT = { 'boards/Board.yoloboard': JSON.stringify(BOARD), 'notes/Target.md': '# Target', 'pic.png': '' }
const read = async (root: Context, path: string) => JSON.parse(new TextDecoder().decode(await root.fs.read(path))) as typeof BOARD

describe("a board's text", () => {
  it('is a line per piece of text, each of which knows its card', () => {
    const text = boardText(JSON.stringify(BOARD))
    expect(text.text).toBe('See [[Target]]\nand #idea\nnotes/Target.md\npic.png\nPile')
    expect([0, 1, 2, 3, 4, 5].map((line) => nodeAtLine(text, line))).toEqual(['a', 'a', 'b', 'c', 'd', null])
  })

  it('is empty for what is not a board, which is left alone', () => {
    expect(boardText('{"nodes": [').text).toBe('')
    expect(rewriteBoardText('{"nodes": [', [{ from: 0, to: 0, insert: 'x' }])).toBe('{"nodes": [')
  })
})

describe('boards in the index', () => {
  it('link to the files their cards show and to what their text links to', async () => {
    const root = await host(VAULT)
    await root.use(whiteboardMetadata)
    await root.metadata.settled()
    const backlinks = await root.metadata.backlinks('notes/Target.md')
    expect(backlinks.map(({ source, links, lines }) => [source, links.map((l) => l.kind), lines.map((l) => l.line)])).toEqual([
      ['boards/Board.yoloboard', ['wikilink', 'path'], [0, 2]],
    ])
    expect(await root.metadata.tags()).toEqual([{ tag: 'idea', count: 1 }])
    expect((await root.metadata.search('pile')).map((result) => result.path)).toEqual(['boards/Board.yoloboard'])
  })

  it('follow a renamed note, and keep everything else in the file', async () => {
    const root = await host(VAULT)
    await root.use(whiteboardMetadata)
    expect(await root.vaultOps.rename('notes/Target.md', 'archive/Goal.md')).toEqual({ updated: ['boards/Board.yoloboard'] })
    const [text, note, ...rest] = BOARD.nodes
    expect(await read(root, 'boards/Board.yoloboard')).toEqual({
      ...BOARD,
      nodes: [{ ...text, text: 'See [[Goal]]\nand #idea' }, { ...note, file: 'archive/Goal.md' }, ...rest],
    })
  })

  it('follow a renamed folder, and are followed themselves', async () => {
    const root = await host({
      ...VAULT,
      'Outer.yoloboard': JSON.stringify({ nodes: [{ id: 'p', type: 'file', file: 'boards/Board.yoloboard' }] }),
    })
    await root.use(whiteboardMetadata)
    await root.vaultOps.rename('notes', 'texts')
    expect((await read(root, 'boards/Board.yoloboard')).nodes[1]!.file).toBe('texts/Target.md')
    await root.vaultOps.rename('boards/Board.yoloboard', 'Inner.yoloboard')
    expect((await read(root, 'Outer.yoloboard')).nodes[0]!.file).toBe('Inner.yoloboard')
  })

  it('leave no trace when the plugin is unloaded', async () => {
    const root = await host(VAULT)
    const { before, loaded, after } = await loadAndUnload(root, whiteboardMetadata)
    expect(loaded['service:metadata']).toContain('whiteboard')
    expect(after).toEqual(before)
  })
})
