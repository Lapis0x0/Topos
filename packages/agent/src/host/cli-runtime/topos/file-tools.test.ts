import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Context } from '@topos/cordis'
import { NodeFileSystem } from '@topos/core/host'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { applyEdits, fileTools } from './file-tools.ts'
import { globToRegExp } from './glob.ts'

describe('edit', () => {
  const edit = (text: string, oldText: string, newText: string) => applyEdits(text, [{ oldText, newText }], 'Note.md')

  it('leaves everything else byte for byte', () => {
    expect(edit('\uFEFFa\r\nb\r\nc\n', 'a\nb', 'x\ny')).toBe('\uFEFFx\r\ny\r\nc\n')
  })
  it('finds typographic variants without touching the rest of the line', () => {
    expect(edit('他说，“好” — 然后走了', '"好" -', '"不" -')).toBe('他说，"不" - 然后走了')
  })
  it('makes several changes against the text as it was', () => {
    expect(
      applyEdits(
        'a b c',
        [
          { oldText: 'c', newText: 'a' },
          { oldText: 'a', newText: 'c' },
        ],
        'Note.md',
      ),
    ).toBe('c b a')
  })
  it('refuses what is not there, or there twice, or overlaps', () => {
    expect(() => edit('a', 'b', 'c')).toThrow('not in Note.md')
    expect(() => edit('a a', 'a', 'c')).toThrow('more than once')
    expect(() =>
      applyEdits(
        'abc',
        [
          { oldText: 'ab', newText: '' },
          { oldText: 'bc', newText: '' },
        ],
        'Note.md',
      ),
    ).toThrow('overlaps')
  })
  it('takes $ in the new text as it is', () => {
    expect(edit('a', 'a', '$& $1')).toBe('$& $1')
  })
})

describe('looking through files', () => {
  let vault: string
  let fiber: ReturnType<Context['use']>
  let tools: ReturnType<typeof fileTools>
  beforeEach(async () => {
    vault = await mkdtemp(join(tmpdir(), 'topos-files-'))
    await mkdir(join(vault, 'sub/.hidden'), { recursive: true })
    await writeFile(join(vault, 'A.md'), 'one\ntwo\nthree\n')
    await writeFile(join(vault, 'sub/B.md'), `two\n${'a'.repeat(40)}!\n`)
    await writeFile(join(vault, 'sub/.hidden/C.md'), 'two')
    await writeFile(join(vault, 'sub/data.bin'), new Uint8Array([0, 255, 1]))
    const ctx = new Context()
    fiber = ctx.use(NodeFileSystem, { root: vault })
    await fiber
    tools = fileTools({ fs: ctx.fs, vault })
  })
  afterEach(async () => {
    await fiber.dispose()
    await rm(vault, { recursive: true, force: true })
  })
  const run = async (name: string, input: Record<string, unknown>) => {
    const { content } = await tools.find((tool) => tool.name === name)!.run(input, new AbortController().signal, 'c')
    return content[0]!.type === 'text' ? content[0]!.text : ''
  }

  it('searches with a pattern, a glob and lines around', async () => {
    expect(await run('grep', { pattern: '^two' })).toBe('A.md:2: two\nsub/B.md:1: two')
    expect(await run('grep', { pattern: 'TWO', ignoreCase: true, glob: 'A.*', context: 1 })).toBe('A.md:1- one\nA.md:2: two\nA.md:3- three')
    expect(await run('grep', { pattern: 'o(', literal: true })).toBe('No matches.')
  })
  it('gives up on a pattern that never ends', async () => {
    await expect(run('grep', { pattern: '^(a+)+$' })).rejects.toThrow('too long')
  })
  it('reads a piece of a file, and says how to go on', async () => {
    expect(await run('read', { path: 'A.md', offset: 2, limit: 1 })).toBe('two\n[Lines 2-2 of 4. Continue with offset=3.]')
    await expect(run('read', { path: 'sub/data.bin' })).rejects.toThrow('not a text file')
    await expect(run('read', { path: 'None.md' })).rejects.toThrow('There is no file')
  })
  it('finds files by name', async () => {
    expect(await run('find', { pattern: '*.md' })).toBe('A.md\nsub/B.md')
    expect(await run('find', { pattern: 'sub/*' })).toBe('sub/B.md\nsub/data.bin')
  })
})

it.each([
  ['*.md', 'a/b.md', true],
  ['a/*.md', 'a/b/c.md', false],
  ['a/**/*.md', 'a/b/c.md', true],
  ['a/**/*.md', 'a/c.md', true],
  ['*.{md,txt}', 'x.txt', true],
  ['[ab]?.md', 'b1.md', true],
  ['(x).md', '(x).md', true],
])('the glob %s on %s', (glob, path, matches) => expect(globToRegExp(glob).test(path)).toBe(matches))
