// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Context } from '@topos/cordis'
import { registrationSnapshot } from '../testing/lifecycle.ts'
import { MemoryFileSystem } from '../testing/memory-fs.ts'
import { Config } from './config.ts'
import { Dialogs } from './dialogs.ts'
import { Addresses } from './framework/addresses.ts'
import { PlaceholderPage } from './framework/Placeholder.tsx'
import { fileAddresses } from './framework/files.ts'
import { Views } from './framework/views.ts'
import { I18n } from './i18n.ts'
import { coreMessages } from './messages.ts'
import { PluginManager, type OptionalPlugin } from './plugins.ts'
import { FrameworkContext } from './ui/hooks.ts'
import { Vault } from './vault.ts'
import { PluginSettings } from './views/SettingsPages.tsx'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const FILE = '.topos/config/plugins.json'
const tick = (ms = 0) => new Promise((done) => setTimeout(done, ms))

const cleanups: (() => unknown)[] = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup()
})

/** A plugin for boards and chats. */
function boards() {
  const load = vi.fn(async () => {
    await tick(1)
    const plugin = (ctx: Context) => {
      ctx.addresses.register({
        id: 'chat',
        scheme: { type: 'chat' },
        describe: (_, emit) => {
          emit({ icon: 'note', title: 'Live' })
          return () => {}
        },
      })
    }
    plugin.inject = ['addresses']
    return plugin
  })
  const entry: OptionalPlugin = {
    id: 'boards',
    title: () => 'Boards',
    icon: 'board',
    load,
    settings: 'boards',
    shows: {
      files: [{ extensions: ['board'], icon: 'board', hideExtension: true }],
      addresses: [{ type: 'chat', title: () => 'Chat', icon: 'link' }],
    },
  }
  return { entry, load }
}

async function app(catalog: OptionalPlugin[], enabled?: Record<string, boolean>) {
  const root = new Context()
  const fiber = root.use((ctx: Context) => {
    ctx.use(MemoryFileSystem, { 'Plan.board': '{}', ...(enabled && { [FILE]: JSON.stringify({ enabled }) }) })
    ctx.use(I18n, { locale: 'zh' })
    ctx.use(Config)
    ctx.use(Vault)
    ctx.use(Addresses)
    ctx.use(fileAddresses)
    ctx.use(Dialogs)
    ctx.use(Views)
    ctx.use(PluginManager, { catalog })
  })
  cleanups.push(() => fiber.dispose())
  await expect.poll(() => root.get('plugins', false)).toBeDefined()
  root.i18n.define(coreMessages)
  await expect.poll(() => [...root.plugins.states.getSnapshot().values()].includes('loading')).toBe(false)
  return root
}

async function draw(root: Context, element: React.ReactElement) {
  const host = document.createElement('div')
  document.body.append(host)
  const react = createRoot(host)
  await act(async () => react.render(<FrameworkContext.Provider value={root}>{element}</FrameworkContext.Provider>))
  cleanups.unshift(async () => {
    await act(async () => react.unmount())
    host.remove()
  })
  return host
}

/** An address is described while someone looks. */
function titleAt(root: Context, address: string) {
  const source = root.addresses.watch(address)
  cleanups.unshift(source.subscribe(() => {}))
  return () => {
    const state = source.getSnapshot()
    return state.status === 'ready' ? state.descriptor.title : state.status
  }
}

describe('the plugin switches', () => {
  it('brings in the code of a plugin only when it is switched on', async () => {
    const { entry, load } = boards()
    const root = await app([entry], { boards: false })
    expect(load).not.toHaveBeenCalled()
    expect(root.plugins.states.getSnapshot().get('boards')).toBe('off')
    await root.plugins.setEnabled('boards', true)
    expect(load).toHaveBeenCalledTimes(1)
    expect([...root.plugins.loaded.getSnapshot()]).toEqual(['boards'])
  })

  it('keeps the names of what a plugin shows while it is off, and gives way to the plugin', async () => {
    const { entry } = boards()
    const root = await app([entry], { boards: false })
    const chat = titleAt(root, 'topos:chat/1')
    const board = titleAt(root, 'Plan.board')
    expect([chat(), board()]).toEqual(['Chat', 'Plan'])
    await root.plugins.setEnabled('boards', true)
    expect(chat()).toBe('Live')
    await root.plugins.setEnabled('boards', false)
    expect(chat()).toBe('Chat')
  })

  it('leaves nothing behind after ten rounds', async () => {
    const { entry } = boards()
    const root = await app([entry], { boards: false })
    const before = registrationSnapshot(root)
    for (let i = 0; i < 10; i++) {
      void root.plugins.setEnabled('boards', true)
      await tick(i % 4)
      await root.plugins.setEnabled('boards', false)
    }
    await expect.poll(() => root.plugins.states.getSnapshot().get('boards')).toBe('off')
    expect(registrationSnapshot(root)).toEqual(before)
  })

  it('follows a switch made in another window', async () => {
    const { entry } = boards()
    const root = await app([entry])
    await root.fs.write(FILE, new TextEncoder().encode(JSON.stringify({ enabled: { boards: false } })))
    await expect.poll(() => root.plugins.states.getSnapshot().get('boards')).toBe('off')
  })

  it('saves first, and keeps the plugin until that worked', async () => {
    const { entry } = boards()
    const root = await app([entry])
    let broken = true
    const saving = vi.fn(async () => {
      if (broken) throw new Error('disk full')
    })
    root.on('client/saving', saving)
    const off = root.plugins.setEnabled('boards', false)
    await expect.poll(() => saving.mock.calls.length).toBeGreaterThan(0)
    expect(root.plugins.loaded.getSnapshot().has('boards')).toBe(true)
    broken = false
    await off
    expect(root.plugins.loaded.getSnapshot().has('boards')).toBe(false)
  })

  it('switches two at once without one undoing the other', async () => {
    const { entry } = boards()
    const root = await app([entry, { ...boards().entry, id: 'more', shows: undefined, load: () => () => {} }])
    await Promise.all([root.plugins.setEnabled('boards', false), root.plugins.setEnabled('more', false)])
    expect([...root.plugins.loaded.getSnapshot()]).toEqual([])
  })

  it('takes its pages down and saves what they held before the plugin goes', async () => {
    const order: string[] = []
    const plugin = (ctx: Context) => {
      ctx.use(
        Object.assign(
          (ctx: Context) => {
            ctx.views.register({ id: 'page', title: () => '', patterns: [{ file: ['board'] }], scale: 'page', component: () => null })
            ctx.effect(() => () => void order.push('unloaded'))
          },
          { inject: ['views'] },
        ),
      )
    }
    const root = await app([{ ...boards().entry, load: () => plugin }])
    await expect.poll(() => root.views.definitions.getSnapshot().length).toBe(1)
    root.views.definitions.subscribe(() => order.includes('down') || order.push('down'))
    root.on('client/saving', async () => void order.push('saved'))
    await root.plugins.setEnabled('boards', false)
    expect(order).toEqual(['saved', 'down', 'saved', 'unloaded'])
  })

  it('says when its code could not be brought in, and tries again', async () => {
    const { entry, load } = boards()
    load.mockRejectedValueOnce(new Error('offline'))
    const root = await app([entry])
    expect(root.plugins.states.getSnapshot().get('boards')).toBe('failed')
    const page = await draw(root, <PlaceholderPage address="Plan.board" />)
    expect(page.textContent).toContain('Boards 没能加载')
    await act(async () => {
      page.querySelector('button')!.click()
      await tick(20)
    })
    expect(root.plugins.states.getSnapshot().get('boards')).toBe('on')
  })
})

describe('a page of a plugin that is off', () => {
  it('names the plugin and switches it on', async () => {
    const { entry } = boards()
    const root = await app([entry], { boards: false })
    const page = await draw(root, <PlaceholderPage address="Plan.board" />)
    expect(page.querySelector('h2')!.textContent).toBe('Plan')
    expect(page.textContent).toContain('Boards 已停用')
    const button = page.querySelector('button')!
    expect(button.textContent).toBe('启用 Boards')
    await act(async () => {
      button.click()
      await tick(20)
    })
    expect(root.plugins.isEnabled('boards')).toBe(true)
  })
})

describe('the page of plugins', () => {
  const plain = (id: string): OptionalPlugin => ({ id, title: () => id, icon: 'tag', load: () => () => {} })

  it('asks before something is cut short', async () => {
    const { entry } = boards()
    const root = await app([entry])
    root.plugins.onSwitchOff('boards', () => ['还有 1 个对话正在进行。'])
    const page = await draw(root, <PluginSettings ctx={root} />)
    const flip = () => act(async () => page.querySelector<HTMLElement>('[data-plugin="boards"]')!.click())
    await flip()
    const asked = root.dialogs.current.getSnapshot()
    expect(asked).toMatchObject({ kind: 'confirm', options: { title: '停用 Boards？', message: '还有 1 个对话正在进行。停用后会中断。' } })
    await act(async () => root.dialogs.close())
    expect(root.plugins.isEnabled('boards')).toBe(true)
    await flip()
    await act(async () => {
      const dialog = root.dialogs.current.getSnapshot()
      if (dialog?.kind === 'confirm') dialog.done(true)
      await tick(20)
    })
    expect(root.plugins.isEnabled('boards')).toBe(false)
  })

  it('leads to the settings of a plugin that is on and has some', async () => {
    const { entry } = boards()
    const root = await app([entry, plain('tags')])
    const page = await draw(root, <PluginSettings ctx={root} />)
    expect(page.querySelectorAll('[aria-label="Boards 设置"]')).toHaveLength(1)
    await act(async () => root.plugins.setEnabled('boards', false))
    expect(page.querySelectorAll('[aria-label="Boards 设置"]')).toHaveLength(0)
  })

  it('has a filter once there are many', async () => {
    const small = await app(['a', 'b'].map(plain))
    const few = await draw(small, <PluginSettings ctx={small} />)
    expect(few.querySelectorAll('[data-plugin]')).toHaveLength(2)
    expect(few.querySelector('.topos-list-filter')).toBeNull()
    const root = await app(Array.from({ length: 9 }, (_, i) => plain(`plugin-${i}`)))
    await root.plugins.setEnabled('plugin-3', false)
    const page = await draw(root, <PluginSettings ctx={root} />)
    const rows = () => [...page.querySelectorAll('[data-plugin]')].map((row) => row.getAttribute('data-plugin'))
    expect(rows()).toHaveLength(9)
    await act(async () => page.querySelector<HTMLElement>('.topos-list-filter [data-value="off"]')!.click())
    expect(rows()).toEqual(['plugin-3'])
  })
})
