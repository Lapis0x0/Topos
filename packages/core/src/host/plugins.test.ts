import { describe, expect, it } from 'vitest'
import { Context } from '@topos/cordis'
import { PLUGINS_CONFIG } from '../shared/index.ts'
import { registrationSnapshot } from '../testing/lifecycle.ts'
import { MemoryFileSystem } from '../testing/memory-fs.ts'
import { HostPlugins, type HostPlugin } from './plugins.ts'
import { RpcServer } from './rpc-server.ts'

const FILE = `.topos/config/${PLUGINS_CONFIG}.json`
const tick = (ms = 0) => new Promise((done) => setTimeout(done, ms))

async function host(catalog: HostPlugin[], files: Record<string, string> = {}) {
  const root = new Context()
  const fiber = root.use((ctx: Context) => {
    ctx.use(MemoryFileSystem, files)
    ctx.use(RpcServer)
    ctx.use(HostPlugins, { catalog })
  })
  await expect.poll(() => root.get('hostPlugins', false)).toBeDefined()
  await root.hostPlugins.settled()
  const flip = (enabled: Record<string, boolean>) => root.fs.write(FILE, new TextEncoder().encode(JSON.stringify({ enabled })))
  return { root, fiber, flip }
}

/** A plugin that exposes `name`, and takes a while to stop what it runs. */
function worker(name: string) {
  const seen = { loads: 0, running: 0, most: 0 }
  const plugin = (ctx: Context) => {
    seen.running++
    seen.most = Math.max(seen.most, seen.running)
    ctx.effect(() => async () => {
      await tick(5)
      seen.running--
    })
    ctx.rpc.expose(name as never, { ping: () => 'pong' } as never)
  }
  plugin.inject = ['rpc']
  const entry: HostPlugin = {
    id: name,
    services: [name],
    load: async () => {
      seen.loads++
      await tick(2)
      return plugin
    },
  }
  return { entry, seen }
}

describe('the host side of the plugin switches', () => {
  it('follows the file, and never brings in the code of what is off', async () => {
    const a = worker('a')
    const b = worker('b')
    const { root, flip } = await host([a.entry, b.entry], { [FILE]: JSON.stringify({ enabled: { b: false } }) })
    expect(root.hostPlugins.loaded()).toEqual(['a'])
    expect(b.seen.loads).toBe(0)
    await flip({ a: false, b: true })
    await root.hostPlugins.settled()
    expect(root.hostPlugins.loaded()).toEqual(['b'])
    expect([a.seen.running, b.seen.running]).toEqual([0, 1])
  })

  it('leaves nothing behind after ten rounds, and never runs one twice', async () => {
    const a = worker('a')
    const { root, flip } = await host([a.entry], { [FILE]: JSON.stringify({ enabled: { a: false } }) })
    const before = registrationSnapshot(root)
    for (let i = 0; i < 10; i++) {
      await flip({ a: true })
      // at any moment of its loading or unloading
      await tick(i)
      await flip({ a: false })
    }
    await root.hostPlugins.settled()
    expect(a.seen.running).toBe(0)
    expect(a.seen.most).toBe(1)
    expect(registrationSnapshot(root)).toEqual(before)
  })

  it('keeps a client waiting for a service that is on its way, and no other', async () => {
    const a = worker('a')
    const { root, flip } = await host([a.entry], { [FILE]: JSON.stringify({ enabled: { a: false } }) })
    await root.parallel('rpc/missing', 'a')
    expect(root.rpc.exposed()).toEqual([])
    void flip({ a: true })
    await tick()
    await root.parallel('rpc/missing', 'a')
    expect(root.rpc.exposed()).toEqual(['a'])
  })

  it('goes on without a plugin whose code cannot be brought in, and tries it again when it is switched', async () => {
    let broken = true
    const a = worker('a')
    const load = () => (broken ? Promise.reject(new Error('no such file')) : a.entry.load())
    const { root, flip } = await host([{ ...a.entry, load }])
    expect(root.hostPlugins.loaded()).toEqual([])
    broken = false
    await flip({ a: true })
    await root.hostPlugins.settled()
    expect(root.hostPlugins.loaded()).toEqual(['a'])
  })

  it('stops what runs when the host stops', async () => {
    const a = worker('a')
    const { fiber } = await host([a.entry])
    expect(a.seen.running).toBe(1)
    await fiber.dispose()
    expect(a.seen.running).toBe(0)
  })
})
