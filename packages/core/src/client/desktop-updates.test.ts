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

const PAUSE = 500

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
    applyUpdate: vi.fn(async (_: boolean): Promise<boolean | void> => {}),
    restart: vi.fn(async () => {}),
    onUpdate: vi.fn((listener: (now: boolean) => void) => {
      tell = listener
      return () => (tell = () => {})
    }),
  }
  const load = () => root.use(desktopUpdates, { bridge, pause: PAUSE })
  return { root, bridge, load, tell: (now = false) => tell(now) }
}

describe('desktop updates', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    document.body.innerHTML = ''
  })

  it('save, then change, at once', async () => {
    const { root, bridge, load, tell } = await setup()
    const order: string[] = []
    root.on('client/saving', async () => void order.push('save'))
    bridge.applyUpdate.mockImplementation(async () => void order.push('apply'))
    await load()
    tell()
    await vi.advanceTimersByTimeAsync(0)
    expect(order).toEqual(['save', 'apply'])
  })

  it('let a key and a word being composed come to an end', async () => {
    const { bridge, load, tell } = await setup()
    await load()
    window.dispatchEvent(new Event('compositionstart'))
    tell()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(bridge.prepareUpdate).not.toHaveBeenCalled()
    window.dispatchEvent(new Event('compositionend'))
    await vi.advanceTimersByTimeAsync(1000)
    expect(bridge.applyUpdate).toHaveBeenCalledOnce()

    const typing = await setup()
    await typing.load()
    window.dispatchEvent(new Event('keydown'))
    typing.tell()
    await vi.advanceTimersByTimeAsync(PAUSE - 1)
    expect(typing.bridge.prepareUpdate).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(typing.bridge.applyUpdate).toHaveBeenCalledOnce()
  })

  it('wait for an open dialog and a field being filled in', async () => {
    const { root, bridge, load, tell } = await setup()
    await load()
    void root.dialogs.confirm({ title: 'Sure?' })
    tell()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(bridge.prepareUpdate).not.toHaveBeenCalled()
    root.dialogs.close()
    const field = document.body.appendChild(document.createElement('input'))
    field.value = 'half a na'
    field.focus()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(bridge.prepareUpdate).not.toHaveBeenCalled()
    field.blur()
    await vi.advanceTimersByTimeAsync(1000)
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
    await vi.advanceTimersByTimeAsync(2000)
    expect(bridge.applyUpdate).toHaveBeenCalledOnce()
  })

  it('wait for the settings’ window when that is in use, and for no answer of an older app', async () => {
    const { bridge, load, tell } = await setup()
    bridge.applyUpdate.mockResolvedValueOnce(false)
    await load()
    tell()
    await vi.advanceTimersByTimeAsync(0)
    expect(bridge.applyUpdate).toHaveBeenCalledOnce()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(bridge.applyUpdate).toHaveBeenCalledTimes(2)
  })

  it('keep the page when typing went on while the new build started', async () => {
    const { bridge, load, tell } = await setup()
    bridge.prepareUpdate.mockImplementation(async () => {
      window.dispatchEvent(new Event('keydown'))
      return true
    })
    await load()
    tell()
    await vi.advanceTimersByTimeAsync(0)
    expect(bridge.prepareUpdate).toHaveBeenCalledOnce()
    expect(bridge.applyUpdate).not.toHaveBeenCalled()
  })

  it('take a build that came while another, which does not start, was being prepared', async () => {
    const { bridge, load, tell } = await setup()
    let fail: (started: boolean) => void = () => {}
    bridge.prepareUpdate.mockImplementationOnce(() => new Promise<boolean>((done) => (fail = done)))
    await load()
    tell()
    await vi.advanceTimersByTimeAsync(0)
    tell()
    fail(false)
    await vi.advanceTimersByTimeAsync(0)
    expect(bridge.applyUpdate).toHaveBeenCalledOnce()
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
