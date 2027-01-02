import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { newWebSearchProvider, DEFAULT_WEB_SEARCH, type WebSearchProvider } from '../../core/web-search/types.ts'
import { isPrivate, readPage } from './page.ts'
import { readBing, searchWeb } from './providers.ts'
import { webTools } from './web-tools.ts'

const signal = () => new AbortController().signal
let server: Server | undefined

/** A site on this machine, which goes by every name here. */
async function site(answer: Parameters<typeof createServer>[1]) {
  server = createServer(answer)
  await new Promise<void>((done) => server!.listen(0, '127.0.0.1', done))
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const visit: typeof fetch = (address, init) => fetch(new URL(new URL(address as string).pathname, url), init)
  return { url, read: (address: string) => readPage(address, signal(), visit, async () => ['93.184.216.34']) }
}

afterEach(() => {
  server?.close()
  server = undefined
})

describe('reading a page', () => {
  it('gives its text as Markdown, following where it moved', async () => {
    const { read } = await site((incoming, response) => {
      if (incoming.url === '/old') return void response.writeHead(302, { location: '/new' }).end()
      const html = '<html><head><title>A &amp; B</title></head><body><script>no()</script><h1>Hi</h1><p>A <b>word</b></p></body></html>'
      response.writeHead(200, { 'content-type': 'text/html' }).end(html)
    })
    expect(await read('http://example.com/old')).toEqual({
      url: 'http://example.com/new',
      title: 'A & B',
      content: '# Hi\n\nA **word**',
    })
  })

  it('reads the encodings pages are in', async () => {
    const { read } = await site((_, response) =>
      response.writeHead(200, { 'content-type': 'text/plain; charset=gbk' }).end(Buffer.from([0xc4, 0xe3, 0xba, 0xc3])),
    )
    expect((await read('http://example.com/')).content).toBe('你好')
  })

  it('does not go to this machine or the network around it, by address, by name or sent there by a page', async () => {
    for (const address of ['127.0.0.1', '10.1.2.3', '192.168.1.1', '169.254.169.254', '::1', '::ffff:127.0.0.1', 'fd00::1'])
      expect(isPrivate(address), address).toBe(true)
    for (const address of ['1.1.1.1', '198.18.0.5', '2606:4700::1111']) expect(isPrivate(address), address).toBe(false)
    const { url, read } = await site((_, response) => response.writeHead(302, { location: 'http://2130706433/' }).end())
    await expect(readPage(url, signal(), fetch)).rejects.toThrow('local machine')
    await expect(readPage(url.replace('127.0.0.1', 'localhost'), signal(), fetch)).rejects.toThrow('local machine')
    await expect(read('http://example.com/')).rejects.toThrow('local machine')
    await expect(readPage('http://inside.example/', signal(), fetch, async () => ['93.184.216.34', '10.0.0.7'])).rejects.toThrow(
      'local machine',
    )
    await expect(readPage('file:///etc/passwd', signal(), fetch)).rejects.toThrow('not an http')
  })
})

describe('searching', () => {
  const provider = (more: object) => ({ ...newWebSearchProvider('searxng', 's'), ...more }) as WebSearchProvider

  it('asks the provider and gives as many results as the settings say', async () => {
    const asked: string[] = []
    const { url } = await site((incoming, response) => {
      asked.push(incoming.url!)
      response.end(JSON.stringify({ results: [1, 2, 3].map((n) => ({ title: `T${n}`, url: `https://a.b/${n}`, content: `C${n}` })) }))
    })
    const [search] = webTools({ ...DEFAULT_WEB_SEARCH, resultSize: 2, providers: [provider({ baseUrl: url })] }, fetch)
    const { content } = await search!.run({ query: 'topos 是什么' }, signal(), 'c')
    expect(content).toEqual([{ type: 'text', text: '1. T1\nhttps://a.b/1\nC1\n\n2. T2\nhttps://a.b/2\nC2' }])
    expect(asked).toEqual([`/search?${new URLSearchParams({ q: 'topos 是什么', format: 'json' })}`])
  })

  it('has no search without a provider, and reads pages all the same', () => {
    expect(webTools(DEFAULT_WEB_SEARCH, fetch).map(({ name }) => name)).toEqual(['web_scrape'])
  })

  it('never repeats the key a provider sends back', async () => {
    const key = 'tvly-secret'
    const refuse = async () => new Response(`bad key ${key}`, { status: 401 })
    const tavily = { ...newWebSearchProvider('tavily', 't'), apiKey: key } as WebSearchProvider
    const failure = await searchWeb(tavily, DEFAULT_WEB_SEARCH, { query: 'a', signal: signal(), fetch: refuse }).catch(
      (error: Error) => error,
    )
    expect((failure as Error).message).toBe('Tavily: HTTP 401: bad key …')
  })

  it("reads Bing's page of results", () => {
    const html =
      '<ol><li class="b_algo" data-id><h2><a target="_blank" href="https://a.b/?x=1&amp;y=2" h="ID">One <strong>title</strong></a></h2><div class="b_caption"><p class="x"><span>News</span>Text &amp; more</p></div></li></ol>'
    expect(readBing(html)).toEqual([{ title: 'One title', url: 'https://a.b/?x=1&y=2', text: 'NewsText & more' }])
  })
})
