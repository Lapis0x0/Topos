import { afterEach, describe, expect, it, vi } from 'vitest'
import { Context } from '@topos/cordis'
import { Notifications } from './notifications.ts'

afterEach(() => vi.useRealTimers())

describe('notifications', () => {
  it('show a notice until it times out, keep one with an action until dismissed, and drop a plugin’s notices when it unloads', async () => {
    vi.useFakeTimers()
    const root = new Context()
    await root.use(Notifications)
    root.notifications.show({ message: 'saved' })
    const dismiss = root.notifications.show({ message: 'changed on disk', action: { id: 'file.reload', targets: ['a.md'] } })
    expect(root.notifications.list.getSnapshot().map((n) => n.message)).toEqual(['saved', 'changed on disk'])
    vi.advanceTimersByTime(6000)
    expect(root.notifications.list.getSnapshot().map((n) => n.message)).toEqual(['changed on disk'])
    dismiss()
    expect(root.notifications.list.getSnapshot()).toEqual([])
    const plugin = (ctx: Context) => void ctx.notifications.show({ message: 'from a plugin', timeout: 0 })
    plugin.inject = ['notifications']
    const fiber = root.use(plugin)
    await fiber
    expect(root.notifications.list.getSnapshot()).toHaveLength(1)
    await fiber.dispose()
    expect(root.notifications.list.getSnapshot()).toEqual([])
  })
})
