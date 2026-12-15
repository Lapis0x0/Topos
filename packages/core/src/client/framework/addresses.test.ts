import { describe, expect, it, vi } from 'vitest'
import { Context } from '@topos/cordis'
import { I18n } from '../i18n.ts'
import { coreMessages } from '../messages.ts'
import { Vault } from '../vault.ts'
import { MemoryFileSystem } from '../../testing/memory-fs.ts'
import { loadAndUnload } from '../../testing/lifecycle.ts'
import { Addresses, type DescriptorState } from './addresses.ts'
import { Decorations } from './decorations.ts'
import { fileAddresses } from './files.ts'
import type { LiveSource } from './live.ts'

async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0))
}

async function setup(files: Record<string, string> = {}) {
  const root = new Context()
  await root.use(MemoryFileSystem, files)
  await root.use(I18n, { locale: 'zh' })
  root.i18n.define(coreMessages)
  await root.use(Vault)
  await root.use(Addresses)
  await root.use(Decorations)
  await root.use(fileAddresses)
  return { root, fs: root.fs as MemoryFileSystem }
}

/** Subscribe to a source and return a function reading its latest value; `stop` unsubscribes. */
function watch<T>(source: LiveSource<T>) {
  const stop = source.subscribe(() => {})
  return { read: () => source.getSnapshot(), stop }
}

const ready = (state: DescriptorState) => (state.status === 'ready' ? state.descriptor : undefined)

describe('address descriptors', () => {
  const vault = {
    '学习/认知科学/间隔重复.md': '# 间隔重复\n',
    '学习/认知科学/封面.png': 'png',
    '欢迎.md': 'hi',
  }

  it('describes files, folders, headings and the vault root', async () => {
    const { root } = await setup(vault)
    root.addresses.registerFileType({
      id: 'md',
      extensions: ['md'],
      icon: 'note',
      hideExtension: true,
      iconInReferences: false,
      fragment: (fragment) => ({ icon: fragment.startsWith('^') ? 'link' : 'outline', title: fragment }),
    })
    expect(ready(watch(root.addresses.watch('学习/认知科学/间隔重复.md')).read())).toEqual({
      icon: 'note',
      title: '间隔重复',
      location: '学习/认知科学/',
      iconInReferences: false,
    })
    expect(ready(watch(root.addresses.watch('学习/认知科学/封面.png')).read())).toMatchObject({ icon: 'file', title: '封面.png' })
    expect(ready(watch(root.addresses.watch('学习/')).read())).toEqual({ icon: 'folder', title: '学习', location: undefined })
    expect(ready(watch(root.addresses.watch('/')).read())).toEqual({ icon: 'folder', title: '文件' })
    expect(ready(watch(root.addresses.watch('学习/认知科学/间隔重复.md#为什么有效')).read())).toEqual({
      icon: 'outline',
      title: '为什么有效',
      location: '学习/认知科学/间隔重复.md',
    })
    // A file at the root has no location worth showing.
    expect(ready(watch(root.addresses.watch('欢迎.md')).read())?.location).toBeUndefined()
  })

  it('tells missing, unclaimed and invalid addresses apart', async () => {
    const { root } = await setup(vault)
    expect(watch(root.addresses.watch('没写的笔记.md')).read()).toEqual({ status: 'missing' })
    expect(watch(root.addresses.watch('学习/认知科学/间隔重复.md/')).read()).toEqual({ status: 'missing' })
    expect(watch(root.addresses.watch('topos:search?q=x')).read()).toEqual({ status: 'unclaimed' })
    expect(watch(root.addresses.watch('../outside.md')).read()).toEqual({ status: 'invalid' })
  })

  it('follows the vault: a renamed file goes missing at its old address', async () => {
    const { root, fs } = await setup(vault)
    const old = watch(root.addresses.watch('欢迎.md'))
    const renamed = watch(root.addresses.watch('你好.md'))
    expect(old.read().status).toBe('ready')
    await fs.rename('欢迎.md', '你好.md')
    await settle()
    expect(old.read().status).toBe('missing')
    expect(renamed.read().status).toBe('ready')
  })

  it('asks a file type for details only while a row shows them, and stops it after', async () => {
    const { root } = await setup(vault)
    const stopDetails = vi.fn()
    const details = vi.fn((_path: string, emit: (d: { meta?: string; preview?: string }) => void) => {
      emit({ meta: '3 字', preview: '间隔重复' })
      return stopDetails
    })
    root.addresses.registerFileType({ id: 'md', extensions: ['md'], icon: 'note', details })
    watch(root.addresses.watch('欢迎.md'))
    expect(details).not.toHaveBeenCalled()
    const detailed = watch(root.addresses.watch('欢迎.md', { details: true }))
    expect(details).toHaveBeenCalledWith('欢迎.md', expect.any(Function))
    expect(ready(detailed.read())).toMatchObject({ meta: '3 字', preview: '间隔重复' })
    detailed.stop()
    expect(stopDetails).toHaveBeenCalled()
  })

  it('lets one provider own each kind of address', async () => {
    const { root } = await setup()
    root.addresses.register({
      id: 'search',
      scheme: { type: 'search' },
      describe: (_, emit) => (emit({ icon: 'search', title: 'q' }), () => {}),
    })
    expect(() => root.addresses.register({ id: 'other', scheme: { type: 'search' }, describe: () => () => {} })).toThrow(
      /already describes/,
    )
    expect(() => root.addresses.register({ id: 'files-again', scheme: 'path', describe: () => () => {} })).toThrow(/already describes/)
  })

  it('re-describes watched addresses when a provider arrives or leaves', async () => {
    const { root } = await setup()
    const search = watch(root.addresses.watch('topos:search?q=复习'))
    expect(search.read().status).toBe('unclaimed')
    const plugin = (ctx: Context) => {
      ctx.addresses.register({
        id: 'search',
        scheme: { type: 'search' },
        describe: (address, emit) => {
          emit({ icon: 'search', title: address.scheme === 'topos' ? address.params.q! : '' })
          return () => {}
        },
      })
      ctx.addresses.registerFileType({ id: 'png', extensions: ['png'], icon: 'file' })
    }
    plugin.inject = ['addresses']
    const { before, loaded, after } = await loadAndUnload(root, plugin)
    expect(loaded['service:addresses']).toEqual({ providers: ['core.files', 'search'], fileTypes: ['png'] })
    expect(after).toEqual(before)
    expect(search.read().status).toBe('unclaimed')
  })

  it('stops describing an address nobody watches', async () => {
    const { root } = await setup(vault)
    const stop = vi.fn()
    root.addresses.register({ id: 'tag', scheme: { type: 'tag' }, describe: (_, emit) => (emit({ icon: 'tag', title: 't' }), stop) })
    const a = watch(root.addresses.watch('topos:tag/复习'))
    const b = watch(root.addresses.watch('topos:tag/复习'))
    a.stop()
    expect(stop).not.toHaveBeenCalled()
    b.stop()
    expect(stop).toHaveBeenCalledTimes(1)
  })
})

describe('decorations', () => {
  it('merges the marks of every provider, in registration order', async () => {
    const { root } = await setup()
    let emitSync: (marks: { label: string; tone?: 'danger' }[]) => void = () => {}
    root.decorations.register({ id: 'sync', decorate: (_, emit) => ((emitSync = emit), () => {}) })
    root.decorations.register({
      id: 'unread',
      decorate: (address, emit) => (emit(address.scheme === 'path' ? [{ label: '未读' }] : []), () => {}),
    })
    const marks = watch(root.decorations.watch('a.md'))
    expect(marks.read()).toEqual([{ id: 'unread:0', label: '未读', tone: undefined }])
    emitSync([{ label: '同步冲突', tone: 'danger' }])
    expect(marks.read().map((mark) => mark.label)).toEqual(['同步冲突', '未读'])
  })

  it('removes a plugin’s marks when it unloads', async () => {
    const { root } = await setup()
    const marks = watch(root.decorations.watch('a.md'))
    const plugin = (ctx: Context) => {
      ctx.decorations.register({ id: 'git', decorate: (_, emit) => (emit([{ label: 'M' }]), () => {}) })
    }
    plugin.inject = ['decorations']
    const { before, loaded, after } = await loadAndUnload(root, plugin)
    expect(loaded['service:decorations']).toEqual(['git'])
    expect(after).toEqual(before)
    expect(marks.read()).toEqual([])
  })
})
