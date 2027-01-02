import { lookup } from 'node:dns'
import { request as httpRequest, type IncomingMessage } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { BlockList, isIP, type LookupFunction } from 'node:net'
import { createBrotliDecompress, createUnzip } from 'node:zlib'
import { htmlToMarkdown } from '../../platform/html-to-markdown.ts'

export interface WebPage {
  url: string
  title?: string
  content: string
}

const MAX_BYTES = 5 * 1024 * 1024
const MAX_REDIRECTS = 5

/** This machine and the networks around it: a page or a note could send the model there. */
const PRIVATE = new BlockList()
for (const [net, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.168.0.0', 16],
  ['224.0.0.0', 3],
  // 198.18.0.0/15 is left out: some VPNs resolve every name to an address in it
] as const)
  PRIVATE.addSubnet(net, prefix, 'ipv4')
for (const [net, prefix] of [
  ['::', 127],
  ['64:ff9b::', 96],
  ['fc00::', 7],
  ['fe80::', 10],
  ['ff00::', 8],
] as const)
  PRIVATE.addSubnet(net, prefix, 'ipv6')

/** An IPv4 address written as IPv6 counts as the IPv4 one. */
export const isPrivate = (address: string): boolean => PRIVATE.check(address, isIP(address) === 6 ? 'ipv6' : 'ipv4')

const refused = () => new Error('This address is on the local machine or network, which is not open to this tool.')

/** Looks at the very address that is connected to: a name cannot answer with one address for the check and another for the request. */
const publicLookup: LookupFunction = (host, options, done) =>
  lookup(host, { ...options, all: true }, (error, addresses) => {
    if (error) return done(error, '', 4)
    if (addresses.some(({ address }) => isPrivate(address))) return done(refused(), '', 4)
    if (options.all) done(null, addresses)
    else done(null, addresses[0]!.address, addresses[0]!.family)
  })

/** A page of the web as Markdown, without what scripts would add to it. */
export async function readPage(address: string, signal: AbortSignal, open = openPublic): Promise<WebPage> {
  let url = parseAddress(address)
  for (let redirects = 0; ; redirects++) {
    const response = await open(url, signal)
    const { statusCode = 0, headers } = response
    if (statusCode >= 300 && statusCode < 400 && headers.location) {
      response.destroy()
      if (redirects === MAX_REDIRECTS) throw new Error('The page redirects too many times.')
      url = parseAddress(new URL(headers.location, url).href)
      continue
    }
    if (statusCode < 200 || statusCode >= 300) {
      response.destroy()
      throw new Error(`The page could not be read (HTTP ${statusCode}).`)
    }
    const type = headers['content-type'] ?? 'text/html'
    if (!/^(text\/|application\/(json|xml|[\w.+-]*\+(json|xml)))/i.test(type)) {
      response.destroy()
      throw new Error(`There is no text at this address, but ${type}.`)
    }
    const bytes = await readAll(response)
    const text = decode(bytes, type)
    if (!/html/i.test(type)) return { url: url.href, content: text }
    const title = /<title[^>]*>([^<]+)<\/title>/i.exec(text)?.[1]?.trim()
    return { url: url.href, ...(title ? { title: htmlToMarkdown(title) } : {}), content: htmlToMarkdown(withoutNoise(text)) }
  }
}

function parseAddress(address: string): URL {
  const url = URL.canParse(address) ? new URL(address) : null
  if (!url || !/^https?:$/.test(url.protocol)) throw new Error(`${address} is not an http or https address.`)
  const host = url.hostname.replace(/^\[|\]$/g, '')
  if (isIP(host) && isPrivate(host)) throw refused()
  return url
}

const openPublic = (url: URL, signal: AbortSignal): Promise<IncomingMessage> =>
  new Promise((done, fail) => {
    const request = (url.protocol === 'https:' ? httpsRequest : httpRequest)(url, {
      signal,
      lookup: publicLookup,
      headers: {
        'user-agent': 'Mozilla/5.0 (compatible; Topos)',
        accept: 'text/html,text/*;q=0.9,*/*;q=0.5',
        'accept-encoding': 'gzip, br',
      },
    })
    request.on('response', done).on('error', fail).end()
  })

async function readAll(response: IncomingMessage): Promise<Buffer> {
  const encoding = response.headers['content-encoding']
  const body = encoding === 'br' ? response.pipe(createBrotliDecompress()) : encoding ? response.pipe(createUnzip()) : response
  response.on('error', (error) => body.destroy(error))
  const parts: Buffer[] = []
  let size = 0
  for await (const part of body as AsyncIterable<Buffer>) {
    size += part.length
    if (size > MAX_BYTES) {
      response.destroy()
      throw new Error('The page is too large.')
    }
    parts.push(part)
  }
  return Buffer.concat(parts)
}

function decode(bytes: Buffer, type: string): string {
  const named = /charset=["']?([\w-]+)/i
  const charset = named.exec(type)?.[1] ?? named.exec(bytes.subarray(0, 2048).toString('latin1'))?.[1] ?? 'utf-8'
  try {
    return new TextDecoder(charset).decode(bytes)
  } catch {
    return new TextDecoder().decode(bytes)
  }
}

/** Without what nobody reads on the page. */
const withoutNoise = (html: string) =>
  html.replace(/<(script|style|noscript|svg|template|head|iframe)\b[\s\S]*?<\/\1\s*>/gi, '').replace(/<!--[\s\S]*?-->/g, '')
