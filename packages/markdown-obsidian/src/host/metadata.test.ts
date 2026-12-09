import { describe, expect, it } from 'vitest'
import { Context } from '@topos/cordis'
import { HostLinkResolver, MetadataIndex, VaultOperations, emptyMetadata } from '@topos/core/host'
import { MemoryFileSystem, loadAndUnload } from '@topos/core/testing'
import { markdownHost } from '@topos/markdown/host'
import { obsidianSyntaxHost, wikilinksHost } from './index.ts'

async function waitFor(predicate: () => boolean): Promise<void> {
  for (let i = 0; i < 200 && !predicate(); i++) await new Promise((r) => setTimeout(r, 5))
}

async function host(files: Record<string, string>, options: { cache?: boolean } = {}) {
  const root = new Context()
  const fiber = root.use((ctx: Context) => {
    ctx.use(MemoryFileSystem, files)
    ctx.use(MetadataIndex, { cache: options.cache ?? false })
    ctx.use(HostLinkResolver)
    ctx.use(VaultOperations)
    ctx.use(markdownHost)
    ctx.use(obsidianSyntaxHost)
  })
  await fiber
  await waitFor(() => root.get('vaultOps', false) !== undefined && root.get('markdownHost', false) !== undefined)
  await new Promise((r) => setTimeout(r, 20))
  await root.metadata.settled()
  return { root, fs: root.fs as MemoryFileSystem, fiber }
}

const VAULT = {
  'Welcome.md': [
    '---',
    'tags: [start, guide]',
    'author: Ada',
    '---',
    '# Welcome',
    '',
    'See [[Target]], [[Target#Part|the part]] and [this](Target.md).',
    '![cat](img/cat.png) and [web](https://example.com)',
    '',
    '## Next',
  ].join('\n'),
  'Target.md': '# Target\n',
  'notes/Second.md': 'Back to [home](../Welcome.md) and [[Welcome]].\r\n',
  'img/cat.png': 'png',
}

describe('Markdown metadata', () => {
  it('indexes headings, links, tags and frontmatter', async () => {
    const { root } = await host(VAULT)
    const meta = (await root.metadata.get('Welcome.md'))!
    expect(meta.headings.map((h) => [h.text, h.level])).toEqual([
      ['Welcome', 1],
      ['Next', 2],
    ])
    expect(meta.links.map((l) => [l.kind, l.link])).toEqual([
      ['wikilink', 'Target'],
      ['wikilink', 'Target#Part'],
      ['markdown', 'Target.md'],
      ['image', 'img/cat.png'],
    ])
    expect(meta.tags).toEqual(['start', 'guide'])
    expect(meta.frontmatter).toEqual({ tags: ['start', 'guide'], author: 'Ada' })
    expect(await root.metadata.get('img/cat.png')).toBeNull()
  })

  it('resolves links and lists backlinks', async () => {
    const { root } = await host(VAULT)
    expect((await root.metadata.resolvedLinks('Welcome.md')).map((l) => l.target)).toEqual([
      'Target.md',
      'Target.md',
      'Target.md',
      'img/cat.png',
    ])
    const [backlink] = await root.metadata.backlinks('Target.md')
    expect(backlink!.source).toBe('Welcome.md')
    expect(backlink!.links).toHaveLength(3)
    expect(backlink!.lines.map((l) => [l.line, l.ranges.length])).toEqual([[6, 3]])
    expect((await root.metadata.search('target part')).map((r) => r.path)).toEqual(['Welcome.md'])
    expect((await root.metadata.search('target')).map((r) => r.path)).toEqual(['Target.md', 'Welcome.md'])
    expect((await root.metadata.backlinks('Welcome.md')).map((b) => b.source)).toEqual(['notes/Second.md'])
    expect(await root.links.resolve('second', 'Welcome.md')).toEqual({ path: 'notes/Second.md', subpath: '' })
  })

  it('follows file changes', async () => {
    const { root, fs } = await host(VAULT)
    fs.externalWrite('New.md', 'Links to [[Target]]')
    await new Promise((r) => setTimeout(r, 10))
    expect((await root.metadata.backlinks('Target.md')).map((b) => b.source)).toEqual(['New.md', 'Welcome.md'])
    fs.externalRemove('Welcome.md')
    await new Promise((r) => setTimeout(r, 10))
    expect((await root.metadata.backlinks('Target.md')).map((b) => b.source)).toEqual(['New.md'])
  })
})

describe('Obsidian syntax in the index', () => {
  it('indexes embeds, inline tags next to frontmatter tags, and block ids', async () => {
    const { root } = await host({
      'Note.md': '---\ntags: [a]\n---\nText #b and #a, ![[Pic.png]].\n\n- item ^blk\n',
      'Pic.png': 'png',
    })
    const meta = (await root.metadata.get('Note.md'))!
    expect(meta.tags).toEqual(['a', 'b'])
    expect(meta.links.map((l) => [l.kind, l.link])).toEqual([['embed', 'Pic.png']])
    expect(meta.blocks).toEqual([{ id: 'blk', from: meta.text.indexOf('item'), to: meta.text.indexOf('^blk') + 4 }])
    expect((await root.metadata.backlinks('Pic.png')).map((b) => b.source)).toEqual(['Note.md'])
    expect(await root.metadata.tags()).toEqual([
      { tag: 'a', count: 1 },
      { tag: 'b', count: 1 },
    ])
  })
})

describe('renaming with link updates', () => {
  it('rewrites wikilinks and Markdown links to a renamed note, keeping subpaths and aliases', async () => {
    const { root, fs } = await host(VAULT)
    const { updated } = await root.vaultOps.rename('Target.md', 'archive/Target Renamed.md')
    expect(updated).toEqual(['Welcome.md'])
    expect(fs.text('Welcome.md')).toContain(
      'See [[Target Renamed]], [[Target Renamed#Part|the part]] and [this](archive/Target%20Renamed.md).',
    )
    expect(fs.text('archive/Target Renamed.md')).toBe('# Target\n')
  })

  it('rewrites relative links inside a moved note and keeps its line endings', async () => {
    const { root, fs } = await host(VAULT)
    await root.vaultOps.rename('notes/Second.md', 'Second.md')
    expect(fs.text('Second.md')).toBe('Back to [home](Welcome.md) and [[Welcome]].\r\n')
  })

  it('moves a folder and updates links to everything in it', async () => {
    const { root, fs } = await host(VAULT)
    await root.vaultOps.rename('img', 'media/images')
    expect(fs.text('Welcome.md')).toContain('![cat](media/images/cat.png)')
  })

  it('writes the full path when the new name is not unique', async () => {
    const { root, fs } = await host({ ...VAULT, 'other/Clash.md': '' })
    await root.vaultOps.rename('Target.md', 'Clash.md')
    expect(fs.text('Welcome.md')).toContain('See [[Clash]],')
    await root.vaultOps.rename('Clash.md', 'deep/Clash.md')
    expect(fs.text('Welcome.md')).toContain('See [[deep/Clash]],')
  })
})

describe('the metadata cache', () => {
  it('reuses unchanged entries on the next start', async () => {
    let extracted = 0
    const counting = (ctx: Context) => {
      ctx.metadata.registerExtractor({
        id: 'count',
        extensions: ['txt'],
        extract: (bytes) => {
          extracted++
          return emptyMetadata(new TextDecoder().decode(bytes))
        },
      })
    }
    counting.inject = ['metadata']
    const files = { 'a.txt': 'a', 'b.txt': 'b' }
    const first = await host(files, { cache: true })
    await first.root.use(counting)
    await first.root.metadata.settled()
    expect(extracted).toBe(2)
    await first.fiber.dispose()
    const cacheText = first.fs.text('.topos/cache/metadata.json')!
    expect(cacheText).toContain('"a.txt"')

    extracted = 0
    const second = await host({ ...files, '.topos/cache/metadata.json': cacheText }, { cache: true })
    await second.root.use(counting)
    await second.root.metadata.settled()
    expect(extracted).toBe(0)
  })
})

describe('host syntax lifecycle', () => {
  it('the wikilink host plugin leaves no trace', async () => {
    const isolated = new Context()
    await isolated.use(markdownHost)
    await waitFor(() => isolated.get('markdownHost', false) !== undefined)
    const { before, loaded, after } = await loadAndUnload(isolated, wikilinksHost)
    expect(loaded['service:markdownHost']).toEqual(['obsidian.wikilink'])
    expect(after).toEqual(before)
  })
})
