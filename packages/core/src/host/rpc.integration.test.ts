import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Context } from '@topos/cordis'
import { isToposError, type FsChange } from '../shared/index.ts'
import { coreHost } from './index.ts'
import { RemoteClient } from '../client/rpc-client.ts'
import { RemoteFileSystem, RemoteLinkResolver } from '../client/remote-services.ts'
import { loadAndUnload } from '../testing/lifecycle.ts'
import { fsRemote, linksRemote, metadataRemote, vaultInfoRemote, vaultRemote } from './remote-services.ts'
import { MetadataIndex } from './metadata.ts'
import { VaultOperations } from './vault-ops.ts'
import { RpcServer } from './rpc-server.ts'
import { HostLinkResolver } from './links.ts'
import { MemoryFileSystem } from '../testing/memory-fs.ts'

const TOKEN = 'test-token'

async function waitFor(predicate: () => boolean, timeout = 3000): Promise<void> {
  const start = Date.now()
  while (!predicate()) {
    if (Date.now() - start > timeout) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 20))
  }
}

describe('host and client over a real WebSocket', () => {
  let dir: string
  let host: Context
  let hostFiber: { dispose(): unknown }
  let client: Context
  let clientFiber: { dispose(): unknown }
  let received: FsChange[]

  const startClient = async (token = TOKEN) => {
    client = new Context()
    received = []
    client.on('fs/changed', (changes) => void received.push(...changes))
    clientFiber = client.use((ctx) => {
      ctx.use(RemoteClient, { url: host.server.url, token, backoff: [20], parting: 200 })
      ctx.use(RemoteFileSystem)
      ctx.use(RemoteLinkResolver)
    })
    await clientFiber
  }

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'topos-rpc-'))
    host = new Context()
    hostFiber = host.use(coreHost, { vault: dir, port: 0, token: TOKEN })
    await hostFiber
    await waitFor(() => (host.get('server', false)?.port ?? 0) > 0)
  })

  afterEach(async () => {
    await clientFiber?.dispose()
    await hostFiber.dispose()
    await rm(dir, { recursive: true, force: true })
  })

  it('round-trips bytes losslessly', async () => {
    await startClient()
    const bytes = new Uint8Array(4096).map((_, i) => (i * 31) & 0xff)
    await client.fs.write('blob.bin', bytes)
    expect([...(await readFile(join(dir, 'blob.bin')))]).toEqual([...bytes])
    expect([...(await client.fs.read('blob.bin'))]).toEqual([...bytes])
  })

  it('leaves a plugin without an answer that was unloaded while it asked, and no other', async () => {
    await startClient()
    const settled: string[] = []
    const plugin = (ctx: Context) => {
      const gone = ctx.remote.service('gone' as never) as unknown as Record<string, () => Promise<unknown>>
      gone.ask!().then(
        () => settled.push('answered'),
        () => settled.push('failed'),
      )
    }
    plugin.inject = ['remote']
    const leaving = client.use(plugin)
    await leaving
    await leaving.dispose()
    await client.use(plugin)
    await waitFor(() => settled.length > 0)
    expect(settled).toEqual(['failed'])
  })

  it('does not go on in a plugin that was unloaded before the answer came, good or bad', async () => {
    await startClient()
    const answers: (() => void)[] = []
    const exposing = (ctx: Context) => {
      const slow = {
        good: () => new Promise((done) => answers.push(() => done('here'))),
        bad: () => new Promise((_, fail) => answers.push(() => fail(new Error('broken')))),
      }
      ctx.rpc.expose('slow' as never, slow as never)
    }
    exposing.inject = ['rpc']
    host.use(exposing)
    const settled: string[] = []
    const plugin = (ctx: Context) => {
      const slow = ctx.remote.service('slow' as never) as unknown as Record<string, () => Promise<unknown>>
      for (const method of ['good', 'bad'])
        slow[method]!().then(
          () => settled.push(`${method} answered`),
          () => settled.push(`${method} failed`),
        )
    }
    plugin.inject = ['remote']
    // what is asked by a part of the plugin goes with the whole
    const whole = client.use((ctx) => void ctx.use(plugin))
    await whole
    await waitFor(() => answers.length === 2)
    await whole.dispose()
    client.use(plugin)
    await waitFor(() => answers.length === 4)
    for (const answer of answers) answer()
    await waitFor(() => settled.length >= 2)
    await new Promise((done) => setTimeout(done, 50))
    expect(settled.sort()).toEqual(['bad failed', 'good answered'])
  })

  it('passes typed errors through', async () => {
    await startClient()
    await expect(client.fs.read('missing.md')).rejects.toSatisfy((e) => isToposError(e, 'NOT_FOUND'))
    await expect(client.fs.read('../x')).rejects.toSatisfy((e) => isToposError(e, 'INVALID_PATH'))
  })

  it('rejects a wrong token and does not retry', async () => {
    await startClient('wrong')
    await waitFor(() => client.remote.status === 'unauthorized')
    await expect(client.fs.list()).rejects.toSatisfy((e) => isToposError(e, 'UNAUTHORIZED'))
    expect(host.rpc.connectionCount).toBe(0)
  })

  it('pushes internal and external changes to the client', async () => {
    await startClient()
    await waitFor(() => client.remote.status === 'open')
    await client.fs.write('a.md', new TextEncoder().encode('x'))
    await waitFor(() => received.some((c) => c.path === 'a.md'))
    expect(received).toContainEqual({ kind: 'create', path: 'a.md', entryKind: 'file', origin: 'internal' })
    await writeFile(join(dir, 'b.md'), 'y')
    await waitFor(() => received.some((c) => c.path === 'b.md'))
    expect(received).toContainEqual({ kind: 'create', path: 'b.md', entryKind: 'file', origin: 'external' })
  })

  it('reconnects and keeps its subscriptions after the connection drops', async () => {
    await startClient()
    await waitFor(() => client.remote.status === 'open')
    host.rpc.closeAll()
    await waitFor(() => client.remote.status === 'connecting')
    await waitFor(() => client.remote.status === 'open')
    await writeFile(join(dir, 'after.md'), 'z')
    await waitFor(() => received.some((c) => c.path === 'after.md'))
    expect(await client.fs.stat('after.md')).toMatchObject({ kind: 'file', size: 1 })
  })

  it('tells the host when nobody listens to a topic any more', async () => {
    const unwatched: string[] = []
    host.on('rpc/unwatched', (topic) => void unwatched.push(topic))
    await startClient()
    const stop = client.remote.subscribe('fs/changed', () => {})
    await waitFor(() => host.rpc.isWatched('fs/changed'))
    stop()
    await client.fs.write('a.md', new Uint8Array())
    // the file system of the client still listens
    expect(unwatched).toEqual([])
    host.rpc.closeAll()
    await waitFor(() => unwatched.length > 0)
    expect(unwatched).toEqual(['fs/changed'])
  })

  it('resolves links on the host', async () => {
    await host.fs.write('Target.md', new TextEncoder().encode('# T'))
    await startClient()
    expect(await client.links.resolve('target#Heading', 'x.md')).toEqual({ path: 'Target.md', subpath: 'Heading' })
    expect(await client.links.resolve('nothing', 'x.md')).toBeNull()
  })

  it('serves vault files over HTTP with the token only', async () => {
    await writeFile(join(dir, 'pic.png'), new Uint8Array([1, 2, 3]))
    const ok = await fetch(`${host.server.url}/files/pic.png?token=${TOKEN}`)
    expect(ok.status).toBe(200)
    expect(ok.headers.get('content-type')).toBe('image/png')
    expect([...new Uint8Array(await ok.arrayBuffer())]).toEqual([1, 2, 3])
    expect((await fetch(`${host.server.url}/files/pic.png?token=nope`)).status).toBe(401)
    const part = await fetch(`${host.server.url}/files/pic.png?token=${TOKEN}`, { headers: { range: 'bytes=1-' } })
    expect([part.status, part.headers.get('content-range')]).toEqual([206, 'bytes 1-2/3'])
    expect([...new Uint8Array(await part.arrayBuffer())]).toEqual([2, 3])
    const beyond = await fetch(`${host.server.url}/files/pic.png?token=${TOKEN}`, { headers: { range: 'bytes=9999-' } })
    expect(beyond.status).toBe(416)
    expect((await fetch(`${host.server.url}/files/none.png?token=${TOKEN}`, { headers: { range: 'bytes=0-' } })).status).toBe(404)
    expect((await fetch(`${host.server.url}/files/..%2F..%2Fetc%2Fpasswd?token=${TOKEN}`)).status).toBe(400)
  })

  it('leaves no registrations behind when the remote plugins unload', async () => {
    for (const plugin of [
      fsRemote,
      linksRemote,
      metadataRemote,
      vaultRemote,
      (ctx: Context) => void ctx.use(vaultInfoRemote, { name: 'v' }),
    ]) {
      const isolated = new Context()
      const base = isolated.use((ctx) => {
        ctx.use(RpcServer)
        ctx.use(MemoryFileSystem)
        ctx.use(MetadataIndex, { cache: false })
        ctx.use(HostLinkResolver)
        ctx.use(VaultOperations)
      })
      await base
      await waitFor(() => isolated.get('links', false) !== undefined && isolated.get('vaultOps', false) !== undefined)
      const { before, loaded, after } = await loadAndUnload(isolated, plugin)
      expect(loaded).not.toEqual(before)
      expect(after).toEqual(before)
      await base.dispose()
    }
  })
})
