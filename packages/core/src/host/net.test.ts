import { createServer, request, type IncomingMessage, type Server } from 'node:http'
import { connect, type AddressInfo } from 'node:net'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Context } from '@topos/cordis'
import { firstProxy, isNearby, Net, type NetConfig } from './net.ts'

const listen = async (server: Server) => {
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  return (server.address() as AddressInfo).port
}

/** What a proxy is for the outside world here: everything beyond it is `origin`. */
let origin: { port: number; asked: IncomingMessage[]; cut: number }
let proxy: { port: number; asked: string[]; auth: (string | undefined)[] }
const servers: Server[] = []
const contexts: Context[] = []

beforeEach(async () => {
  for (const name of ['http_proxy', 'https_proxy', 'all_proxy', 'no_proxy']) {
    vi.stubEnv(name, undefined)
    vi.stubEnv(name.toUpperCase(), undefined)
  }
  origin = { port: 0, asked: [], cut: 0 }
  const world = createServer((incoming, response) => {
    origin.asked.push(incoming)
    response.on('close', () => void (origin.cut += Number(!response.writableFinished)))
    if (incoming.url === '/endless') {
      response.write('on ')
      const more = setInterval(() => response.write('and on '), 10)
      response.on('close', () => clearInterval(more))
    } else if (incoming.url === '/away') response.writeHead(302, { location: `http://127.0.0.1:${origin.port}/here` }).end()
    else response.end(`${incoming.method} ${incoming.url}`)
  })
  origin.port = await listen(world)

  proxy = { port: 0, asked: [], auth: [] }
  const between = createServer((incoming, response) => {
    proxy.asked.push(`${incoming.method} ${incoming.url}`)
    proxy.auth.push(incoming.headers['proxy-authorization'])
    const { pathname } = new URL(incoming.url!)
    const on = request({ port: origin.port, host: '127.0.0.1', path: pathname, method: incoming.method }, (answer) => {
      response.writeHead(answer.statusCode!, answer.headers)
      answer.pipe(response)
    })
    response.on('close', () => on.destroy())
    incoming.pipe(on)
  })
  between.on('connect', (incoming, socket) => {
    proxy.asked.push(`CONNECT ${incoming.url}`)
    const on = connect(origin.port, '127.0.0.1', () => {
      socket.write('HTTP/1.1 200 OK\r\n\r\n')
      on.pipe(socket).pipe(on)
    })
    on.on('error', () => socket.destroy())
    socket.on('error', () => on.destroy())
  })
  proxy.port = await listen(between)
  servers.push(world, between)
})

afterEach(async () => {
  vi.unstubAllEnvs()
  for (const ctx of contexts.splice(0)) await ctx.fiber.dispose()
  for (const server of servers.splice(0)) {
    server.closeAllConnections()
    await new Promise((done) => server.close(done))
  }
})

async function open(config?: NetConfig) {
  const root = new Context()
  contexts.push(root)
  await root.use(Net, config ?? {})
  return root.net.fetch
}
const textOf = async (response: Promise<Response>) => (await response).text()

it('goes by the proxy the environment names, but not to this computer or what is excepted', async () => {
  vi.stubEnv('HTTPS_PROXY', `http://me:p%40ss@127.0.0.1:${proxy.port}`)
  vi.stubEnv('HTTP_PROXY', `http://me:p%40ss@127.0.0.1:${proxy.port}`)
  vi.stubEnv('NO_PROXY', 'direct.invalid')
  const fetch = await open()
  expect(await textOf(fetch('http://models.invalid/v1', { method: 'POST', body: 'hi' }))).toBe('POST /v1')
  expect(proxy.asked).toEqual(['POST http://models.invalid/v1'])
  expect(proxy.auth).toEqual([`Basic ${Buffer.from('me:p@ss').toString('base64')}`])
  expect(await textOf(fetch(`http://127.0.0.1:${origin.port}/near`))).toBe('GET /near')
  await expect(fetch('http://direct.invalid/')).rejects.toThrow()
  expect(proxy.asked).toHaveLength(1)
  // what is behind the tunnel does not speak TLS here; that it was asked for is enough
  await expect(fetch('https://models.invalid/v1')).rejects.toThrow()
  expect(proxy.asked.at(-1)).toBe('CONNECT models.invalid:443')
})

it('takes ALL_PROXY when there is no other, and none at all without one', async () => {
  vi.stubEnv('ALL_PROXY', `http://127.0.0.1:${proxy.port}`)
  expect(await textOf((await open())('http://models.invalid/all'))).toBe('GET /all')
  vi.stubEnv('ALL_PROXY', undefined)
  await expect((await open())('http://models.invalid/none')).rejects.toThrow()
  expect(proxy.asked).toEqual(['GET http://models.invalid/all'])
})

it('asks the system for every address, also for those a redirect leads to', async () => {
  const systemProxy = vi.fn(async (url: string) => (url.includes('straight') ? 'DIRECT' : `PROXY 127.0.0.1:${proxy.port}; DIRECT`))
  const fetch = await open({ systemProxy })
  expect(await textOf(fetch('http://models.invalid/away'))).toBe('GET /here')
  expect(proxy.asked).toEqual(['GET http://models.invalid/away'])
  await expect(fetch('http://straight.invalid/')).rejects.toThrow()
  expect(proxy.asked).toHaveLength(1)
  // never for this computer
  expect(systemProxy.mock.calls.map(([url]) => url)).toEqual(['http://models.invalid', 'http://straight.invalid'])
})

it('goes straight when the system does not answer', async () => {
  const fetch = await open({ systemProxy: () => Promise.reject(new Error('gone')) })
  await expect(fetch('http://models.invalid/')).rejects.toThrow()
  expect(proxy.asked).toEqual([])
})

it('passes an answer on as it comes, and hangs up all the way when it is given up', async () => {
  const fetch = await open({ systemProxy: async () => `PROXY 127.0.0.1:${proxy.port}` })
  const stop = new AbortController()
  const { body } = await fetch('http://models.invalid/endless', { signal: stop.signal })
  const reader = body!.getReader()
  expect(new TextDecoder().decode((await reader.read()).value)).toMatch(/^on /)
  expect(origin.cut).toBe(0)
  stop.abort()
  await expect(
    (async () => {
      while (!(await reader.read()).done);
    })(),
  ).rejects.toThrow()
  await vi.waitFor(() => expect(origin.cut).toBe(1))
  await expect(fetch('http://models.invalid/', { signal: AbortSignal.abort(new Error('before')) })).rejects.toThrow('before')
})

describe('firstProxy', () => {
  it('is the first one that can be used', () => {
    expect(firstProxy('PROXY a:1; DIRECT')).toBe('http://a:1')
    expect(firstProxy('HTTPS a:1')).toBe('https://a:1')
    expect(firstProxy('SOCKS a:1; SOCKS5 [::1]:2')).toBe('socks5://[::1]:2')
    expect(firstProxy('DIRECT; PROXY a:1')).toBeNull()
    expect(firstProxy('')).toBeNull()
    expect(firstProxy('SOCKS4 a:1')).toBeUndefined()
  })
})

describe('isNearby', () => {
  it('is this computer and the local network', () => {
    const near = [
      'localhost',
      'a.localhost',
      '127.0.0.1',
      '10.1.2.3',
      '172.31.0.1',
      '192.168.1.5',
      '[::1]',
      '[fd00::1]',
      'nas.local',
      'ollama',
    ]
    const far = ['api.openai.com', '8.8.8.8', '172.32.0.1', '[2606:4700::1]', 'local.example.com']
    expect(near.filter((host) => !isNearby(host))).toEqual([])
    expect(far.filter(isNearby)).toEqual([])
  })
})
