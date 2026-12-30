import { mkdtemp, readFile, rm, writeFile, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Context } from '@topos/cordis'
import { isToposError, type FsChange } from '../shared/index.ts'
import { NodeFileSystem } from './node-fs.ts'

const enc = (s: string) => new TextEncoder().encode(s)
const dec = (b: Uint8Array) => new TextDecoder().decode(b)

describe('NodeFileSystem', () => {
  let dir: string
  let root: Context
  let changes: FsChange[]
  let fiber: { dispose(): unknown }

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'topos-fs-'))
    root = new Context()
    changes = []
    root.on('fs/changed', (batch) => void changes.push(...batch))
    fiber = root.use(NodeFileSystem, { root: dir, batchDelay: 10 })
    await fiber
  })

  afterEach(async () => {
    await fiber.dispose()
    await rm(dir, { recursive: true, force: true })
  })

  const waitFor = async (predicate: () => boolean, timeout = 3000) => {
    const start = Date.now()
    while (!predicate()) {
      if (Date.now() - start > timeout) throw new Error('timed out waiting for change events')
      await new Promise((r) => setTimeout(r, 20))
    }
  }

  it('writes, reads, lists and stats', async () => {
    await root.fs.write('notes/a.md', enc('# A\n'))
    expect(dec(await root.fs.read('notes/a.md'))).toBe('# A\n')
    expect(await readFile(join(dir, 'notes/a.md'), 'utf8')).toBe('# A\n')
    const list = await root.fs.list()
    expect(list.map((e) => [e.path, e.kind])).toEqual([
      ['notes', 'directory'],
      ['notes/a.md', 'file'],
    ])
    expect((await root.fs.stat('notes/a.md'))?.size).toBe(4)
    expect(await root.fs.stat('missing.md')).toBeNull()
  })

  it('keeps bytes exactly, including a BOM and CRLF', async () => {
    const bytes = new Uint8Array([0xef, 0xbb, 0xbf, ...enc('a\r\nb\r\n')])
    await root.fs.write('crlf.md', bytes)
    expect([...(await root.fs.read('crlf.md'))]).toEqual([...bytes])
  })

  it('hides dot-directories from the listing and leaves no temporary files', async () => {
    await root.fs.write('a.md', enc('x'))
    await root.fs.write('.topos/workspace/web.json', enc('{}'))
    expect((await root.fs.list()).map((e) => e.path)).toEqual(['a.md'])
    expect((await root.fs.list('.topos')).map((e) => e.path)).toEqual(['.topos/tmp', '.topos/workspace', '.topos/workspace/web.json'])
    expect(await root.fs.list('.topos/none')).toEqual([])
    expect(dec(await root.fs.read('.topos/workspace/web.json'))).toBe('{}')
  })

  it('renames, removes and creates directories', async () => {
    await root.fs.write('a/b.md', enc('x'))
    await root.fs.rename('a/b.md', 'c/d.md')
    expect(await root.fs.stat('a/b.md')).toBeNull()
    expect(dec(await root.fs.read('c/d.md'))).toBe('x')
    await root.fs.mkdir('e/f')
    expect((await root.fs.stat('e/f'))?.kind).toBe('directory')
    await root.fs.remove('c')
    expect(await root.fs.stat('c/d.md')).toBeNull()
  })

  it('moves things to the trash and back, keeping both of one name', async () => {
    await root.fs.write('a/b.md', enc('first'))
    const first = await root.fs.trash('a/b.md')
    await root.fs.write('a/b.md', enc('second'))
    const second = await root.fs.trash('a/b.md')
    expect([first, second]).toEqual(['.trash/b.md', '.trash/b 1.md'])
    expect((await root.fs.list()).map((e) => e.path)).toEqual(['a'])
    await root.fs.restore(first, 'a/b.md')
    expect(dec(await root.fs.read('a/b.md'))).toBe('first')
    await expect(root.fs.restore(second, 'a/b.md')).rejects.toSatisfy((e) => isToposError(e, 'ALREADY_EXISTS'))
    await expect(root.fs.restore('a/b.md', 'c.md')).rejects.toSatisfy((e) => isToposError(e, 'INVALID_PATH'))
    // a folder goes and comes back with what is in it
    const folder = await root.fs.trash('a')
    expect(await root.fs.stat('a')).toBeNull()
    await root.fs.restore(folder, 'a')
    expect(dec(await root.fs.read('a/b.md'))).toBe('first')
  })

  it('fails with typed errors', async () => {
    await expect(root.fs.read('missing.md')).rejects.toSatisfy((e) => isToposError(e, 'NOT_FOUND'))
    await expect(root.fs.read('../outside')).rejects.toSatisfy((e) => isToposError(e, 'INVALID_PATH'))
    await root.fs.write('x.md', enc(''))
    await root.fs.write('y.md', enc(''))
    await expect(root.fs.rename('x.md', 'y.md')).rejects.toSatisfy((e) => isToposError(e, 'ALREADY_EXISTS'))
  })

  it('reports its own writes once, as internal, without a watcher echo', async () => {
    await root.fs.write('a.md', enc('one'))
    await root.fs.write('a.md', enc('two'))
    await new Promise((r) => setTimeout(r, 400))
    expect(changes).toEqual([
      { kind: 'create', path: 'a.md', entryKind: 'file', origin: 'internal' },
      { kind: 'modify', path: 'a.md', entryKind: 'file', origin: 'internal' },
    ])
  })

  it('reports changes made by other programs as external', async () => {
    await writeFile(join(dir, 'outside.md'), 'hello')
    await waitFor(() => changes.some((c) => c.path === 'outside.md'))
    expect(changes).toContainEqual({ kind: 'create', path: 'outside.md', entryKind: 'file', origin: 'external' })
  })

  it('reports an external change to a file it wrote itself', async () => {
    await root.fs.write('a.md', enc('mine'))
    await new Promise((r) => setTimeout(r, 200))
    changes.length = 0
    await writeFile(join(dir, 'a.md'), 'theirs')
    await waitFor(() => changes.length > 0)
    expect(changes).toContainEqual({ kind: 'modify', path: 'a.md', entryKind: 'file', origin: 'external' })
  })

  it('ignores external changes inside hidden directories', async () => {
    await mkdir(join(dir, '.git'), { recursive: true })
    await writeFile(join(dir, '.git', 'HEAD'), 'ref')
    await writeFile(join(dir, 'visible.md'), 'x')
    await waitFor(() => changes.some((c) => c.path === 'visible.md'))
    expect(changes.some((c) => c.path.startsWith('.git'))).toBe(false)
  })
})
