// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Context } from '@topos/cordis'
import type { DesktopBridge } from '../shared/desktop.ts'
import { loadAndUnload } from '../testing/lifecycle.ts'
import { MemoryFileSystem } from '../testing/memory-fs.ts'
import { Actions } from './framework/actions.ts'
import { Addresses } from './framework/addresses.ts'
import { I18n } from './i18n.ts'
import { settingsWindow } from './settings-window.ts'
import { Settings } from './settings.ts'
import { Workspace } from './workspace.ts'

/** Listens on the one window all the tests share: unloaded after each. */
let loaded: { dispose(): unknown } | undefined

async function setup() {
  const root = new Context()
  await root.use(MemoryFileSystem, {})
  for (const service of [Addresses, Actions, Settings]) await root.use(service)
  await root.use(I18n, {})
  await root.use(Workspace, { clientKind: 'test', openIn: () => {} })
  let show: (section: string) => void = () => {}
  let leave: (reason: 'close' | 'update') => Promise<boolean> = async () => true
  const close = vi.fn(async () => {})
  const settings = {
    close,
    onShow: (listener: typeof show) => ((show = listener), () => (show = () => {})),
    onLeave: (listener: typeof leave) => ((leave = listener), () => (leave = async () => true)),
  }
  const bridge = { platform: 'darwin', restart: async () => {}, settings } as unknown as DesktopBridge
  const load = async () => void (await (loaded = root.use(settingsWindow, { bridge })))
  return { root, bridge, load, close, show: (section: string) => show(section), leave: (reason: 'close' | 'update') => leave(reason) }
}

const press = (key: string, init: KeyboardEventInit = {}, target: EventTarget = document.body) =>
  target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }))

describe('the settings’ window', () => {
  afterEach(async () => {
    await loaded?.dispose()
    loaded = undefined
    document.body.innerHTML = ''
  })

  it('shows the section it is asked for, in the one page there is', async () => {
    const { root, load, show } = await setup()
    await load()
    const first = root.workspace.modal.getSnapshot()!
    expect(first.address).toBe('topos:settings')
    show('ai/models')
    expect(root.workspace.modal.getSnapshot()).toMatchObject({ id: first.id, address: 'topos:settings/ai/models' })
  })

  it('closes on Escape and ⌘W, unless something in it takes the key', async () => {
    const { load, close } = await setup()
    await load()
    const dialog = document.body.appendChild(document.createElement('div'))
    dialog.setAttribute('data-dragging', '')
    press('Escape')
    dialog.remove()
    const field = document.body.appendChild(document.createElement('input'))
    field.addEventListener('keydown', (event) => event.preventDefault(), { once: true })
    press('Escape', {}, field)
    press('w')
    press('w', { metaKey: true, shiftKey: true })
    expect(close).not.toHaveBeenCalled()
    press('Escape', {}, field)
    press('w', { metaKey: true })
    expect(close).toHaveBeenCalledTimes(2)
  })

  it('takes what is typed and saves before it goes, and stays for an update while it is in use', async () => {
    const { root, load, leave } = await setup()
    await load()
    const order: string[] = []
    root.on('client/saving', async () => void order.push('saved'))
    const field = document.body.appendChild(document.createElement('input'))
    field.addEventListener('blur', () => order.push('left'))
    field.focus()
    press('a', {}, field)
    expect(await leave('update')).toBe(false)
    expect(order).toEqual([])
    expect(await leave('close')).toBe(true)
    expect(order).toEqual(['left', 'saved'])
  })

  it('leaves nothing behind when unloaded', async () => {
    const { root, bridge, close } = await setup()
    const { before, after } = await loadAndUnload(root, settingsWindow, { bridge })
    expect(after).toEqual(before)
    press('Escape')
    expect(close).not.toHaveBeenCalled()
  })
})
