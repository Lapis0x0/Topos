// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Context } from '@topos/cordis'
import { MemoryFileSystem } from '../testing/memory-fs.ts'
import { loadAndUnload } from '../testing/lifecycle.ts'
import { desktopUpdates } from './desktop-updates.ts'
import { Dialogs } from './dialogs.ts'
import { Actions } from './framework/actions.ts'
import { Addresses } from './framework/addresses.ts'
import { I18n } from './i18n.ts'
import { Notifications } from './notifications.ts'
import { Workspace } from './workspace.ts'

const IDLE = 10_000

async function setup(state = { waiting: false, restartNeeded: false }) {
  const root = new Context()
  await root.use(MemoryFileSystem, { 'a.md': 'a' })
  for (const service of [Addresses, Actions, Dialogs, Notifications]) await root.use(service)
  await root.use(I18n, {})
  await root.use(Workspace, { clientKind: 'test', saveDelay: 0 })
  let tell: (now: boolean) => void = () => {}
  const bridge = {
    updateState: vi.fn(async () => state),
    prepareUpdate: vi.fn(async () => true),
    applyUpdate: vi.fn(async (_: boolean) => {}),
    restart: vi.fn(async () => {}),
    onUpdate: vi.fn((listener: (now: boolean) => void) => {
      tell = listener
      return () => (tell = () => {})
    }),
  }
  const load = () => root.use(desktopUpdates, { bridge, idle: IDLE })
  return { root, bridge, load, tell: (now = false) => tell(now) }
}

describe('desktop updates', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.spyOn(document, 'hasFocus').mockReturnValue(true)
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    document.body.innerHTML = ''
  })

  it('wait until nothing was done for a while, save, then change', async () => {
    const { root, bridge, load, tell } = await setup()
    const order: string[] = []
    root.on('client/saving', async () => void order.push('save'))
    bridge.applyUpdate.mockImplementation(async () => void order.push('apply'))
    await load()
    tell()
    await vi.advanceTimersByTimeAsync(IDLE - 1000)
    window.dispatchEvent(new Event('keydown'))
    await vi.advanceTimersByTimeAsync(IDLE - 1000)
    expect(order).toEqual([])
    await vi.advanceTimersByTimeAsync(1000)
    expect(order).toEqual(['save', 'apply'])
  })

  it('change soon while another window is in front, and at once when asked', async () => {
    const one = await setup()
    await one.load()
    vi.mocked(document.hasFocus).mockReturnValue(false)
    one.tell()
    await vi.advanceTimersByTimeAsync(1000)
    expect(one.bridge.applyUpdate).toHaveBeenCalledOnce()

    vi.mocked(document.hasFocus).mockReturnValue(true)
    const two = await setup()
    await two.load()
    two.tell(true)
    await vi.advanceTimersByTimeAsync(0)
    expect(two.bridge.applyUpdate).toHaveBeenCalledOnce()
  })

  it('wait for an open dialog and a field being filled in', async () => {
    const { root, bridge, load, tell } = await setup()
    await load()
    void root.dialogs.confirm({ title: 'Sure?' })
    tell()
    await vi.advanceTimersByTimeAsync(3 * IDLE)
    expect(bridge.prepareUpdate).not.toHaveBeenCalled()
    root.dialogs.close()
    const field = document.body.appendChild(document.createElement('input'))
    field.value = 'half a na'
    field.focus()
    await vi.advanceTimersByTimeAsync(3 * IDLE)
    expect(bridge.prepareUpdate).not.toHaveBeenCalled()
    field.blur()
    await vi.advanceTimersByTimeAsync(IDLE)
    expect(bridge.applyUpdate).toHaveBeenCalledOnce()
  })

  it('keep the page while something cannot be saved, and try again', async () => {
    const { root, bridge, load, tell } = await setup()
    let broken = true
    root.on('client/saving', async () => {
      if (broken) throw new Error('disk full')
    })
    await load()
    tell(true)
    await vi.advanceTimersByTimeAsync(0)
    expect(bridge.applyUpdate).not.toHaveBeenCalled()
    broken = false
    await vi.advanceTimersByTimeAsync(2 * IDLE)
    expect(bridge.applyUpdate).toHaveBeenCalledOnce()
  })

  it('keep the page when typing went on while the new build started', async () => {
    const { bridge, load, tell } = await setup()
    bridge.prepareUpdate.mockImplementation(async () => {
      window.dispatchEvent(new Event('keydown'))
      return true
    })
    await load()
    tell()
    await vi.advanceTimersByTimeAsync(IDLE)
    expect(bridge.prepareUpdate).toHaveBeenCalledOnce()
    expect(bridge.applyUpdate).not.toHaveBeenCalled()
  })

  it('offer a restart when the app itself changed', async () => {
    const { root, load } = await setup({ waiting: false, restartNeeded: true })
    await load()
    await vi.advanceTimersByTimeAsync(0)
    expect(root.notifications.list.getSnapshot().map((notice) => notice.action?.id)).toEqual(['app.restart'])
  })

  it('leave nothing behind when unloaded', async () => {
    const { root, bridge, tell } = await setup()
    const { before, after } = await loadAndUnload(root, desktopUpdates, { bridge })
    expect(after).toEqual(before)
    tell(true)
    await vi.advanceTimersByTimeAsync(0)
    expect(bridge.prepareUpdate).not.toHaveBeenCalled()
  })
})
