import { describe, expect, it, vi } from 'vitest'
import { Context } from '@topos/cordis'
import { MemoryFileSystem } from '@topos/core/testing'
import type { MarkdownEditor } from '@topos/markdown-editor'
import { MarkdownFiles } from './files.ts'

/** An editor stand-in: holds text, records what the model copies into it. */
function editor(text = ''): MarkdownEditor & { text: string; path?: string } {
  const fake: { text: string; path?: string; [key: string]: unknown } = {
    text,
    getDoc: () => fake.text,
    setDoc: (doc: string) => void (fake.text = doc),
    setDocPath: (path: string | null) => void (fake.path = path ?? undefined),
  }
  return fake as unknown as MarkdownEditor & { text: string; path?: string }
}

async function setup(files: Record<string, string>) {
  const root = new Context()
  await root.use(MemoryFileSystem, files)
  await root.use(MarkdownFiles, { saveDelay: 0 })
  return { root, fs: root.fs as MemoryFileSystem, files: root.markdownFiles }
}

const read = async (fs: MemoryFileSystem, path: string) => new TextDecoder().decode(await fs.read(path))

describe('Markdown file models', () => {
  it('give every view of a path the same model, and drop it when the last view lets go', async () => {
    const { files } = await setup({ 'a.md': 'a' })
    const one = files.acquire('a.md')
    const two = files.acquire('a.md')
    expect(two).toBe(one)
    await files.release(one)
    expect(files.open()).toEqual(['a.md'])
    await files.release(two)
    expect(files.open()).toEqual([])
  })

  it('keep two editors on one file in step, and write the file once with what they typed', async () => {
    const { fs, files } = await setup({ 'a.md': 'hello\r\n' })
    const model = files.acquire('a.md')
    files.acquire('a.md')
    const text = await model.load()
    const left = editor(text)
    const right = editor(text)
    model.attach(left)
    model.attach(right)
    const write = vi.spyOn(fs, 'write')
    left.text = 'hello world\n'
    model.edited(left, left.text)
    expect(right.text).toBe('hello world\n')
    right.text = 'hello world!\n'
    model.edited(right, right.text)
    expect(left.text).toBe('hello world!\n')
    await model.flush()
    expect(write).toHaveBeenCalledTimes(1)
    // the line endings the file was read with are kept
    expect(await read(fs, 'a.md')).toBe('hello world!\r\n')
  })

  it('save what was typed when the last view lets go, and show changes made elsewhere in every editor', async () => {
    const { fs, files } = await setup({ 'a.md': 'one' })
    const model = files.acquire('a.md')
    const shown = editor(await model.load())
    const detach = model.attach(shown)
    await fs.write('a.md', new TextEncoder().encode('two'))
    await vi.waitFor(() => expect(shown.text).toBe('two'))
    shown.text = 'three'
    model.edited(shown, 'three')
    detach()
    await files.release(model)
    expect(await read(fs, 'a.md')).toBe('three')
  })

  it('put what is not saved yet on what another program wrote meanwhile, whichever is noticed first', async () => {
    const { fs, files } = await setup({ 'a.md': 'one\ntwo\n' })
    const model = files.acquire('a.md')
    const view = editor(await model.load())
    model.attach(view)
    view.text = 'one, typed\ntwo\n'
    model.edited(view, view.text)
    fs.externalWrite('a.md', 'one\ntwo\nthree\n')
    await model.flush()
    expect(view.text).toBe('one, typed\ntwo\nthree\n')
    expect(await read(fs, 'a.md')).toBe(view.text)
    // the text an agent says it found has what was typed
    expect(model.originalOf('one\ntwo\n')).toBe('one, typed\ntwo\n')
  })

  it('follow a rename, of the file or a folder above it, in the model and its editors', async () => {
    const { fs, files } = await setup({ 'dir/a.md': 'a' })
    const model = files.acquire('dir/a.md')
    const shown = editor(await model.load())
    model.attach(shown)
    await fs.rename('dir', 'moved')
    expect(files.open()).toEqual(['moved/a.md'])
    expect(model.path).toBe('moved/a.md')
    expect(shown.path).toBe('/moved/a.md')
    model.edited(shown, 'b')
    await model.flush()
    expect(await read(fs, 'moved/a.md')).toBe('b')
  })

  it('are all saved before the page goes, or say which could not be', async () => {
    const { root, fs, files } = await setup({ 'a.md': 'a', 'b.md': 'b' })
    const view = editor('a')
    const model = files.acquire('a.md')
    await model.load()
    model.attach(view)
    model.edited(view, 'typed')
    await root.parallel('client/saving')
    expect(await read(fs, 'a.md')).toBe('typed')
    vi.spyOn(fs, 'write').mockRejectedValue(new Error('disk full'))
    model.edited(view, 'more')
    await expect(root.parallel('client/saving')).rejects.toThrow()
    expect(model.unsaved).toBe(true)
  })

  it('take a text from something other than an editor into every editor and the file', async () => {
    const { fs, files } = await setup({ 'a.md': 'one\r\n' })
    const model = files.acquire('a.md')
    const shown = editor(await model.load())
    model.attach(shown)
    await files.write('a.md', 'two\n')
    expect(shown.text).toBe('two\n')
    // kept open by the view, it is saved with the rest
    await model.flush()
    expect(await read(fs, 'a.md')).toBe('two\r\n')
  })

  it('read and write a note no view shows', async () => {
    const { fs, files } = await setup({ 'a.md': 'one\r\n' })
    expect(await files.read('a.md')).toBe('one\n')
    await files.write('a.md', 'two\n')
    expect(await read(fs, 'a.md')).toBe('two\r\n')
    expect(files.open()).toEqual([])
  })

  it('read what is typed but not saved yet', async () => {
    const { files } = await setup({ 'a.md': 'one' })
    const model = files.acquire('a.md')
    model.attach(editor(await model.load()))
    model.edited(undefined, 'typed')
    expect(await files.read('a.md')).toBe('typed')
    await files.release(model)
  })
})
