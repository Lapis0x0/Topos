import { lookup } from 'node:dns/promises'
import { BlockList, isIP } from 'node:net'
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

/** Every address a name stands for. */
const addressesOf = async (host: string): Promise<string[]> => (await lookup(host, { all: true })).map(({ address }) => address)

/** A page of the web as Markdown, without what scripts would add to it. */
export async function readPage(
  address: string,
  signal: AbortSignal,
  fetch: typeof globalThis.fetch,
  resolve = addressesOf,
): Promise<WebPage> {
  let url = new URL(address, 'about:blank')
  for (let redirects = 0; ; redirects++) {
    await checkPublic(url, resolve)
    // followed here: each address on the way is looked at
    const response = await fetch(url.href, {
      signal,
      redirect: 'manual',
      headers: { 'user-agent': 'Mozilla/5.0 (compatible; Topos)', accept: 'text/html,text/*;q=0.9,*/*;q=0.5' },
    })
    const { status, headers } = response
    const location = headers.get('location')
    if (status >= 300 && status < 400 && location) {
      await response.body?.cancel()
      if (redirects === MAX_REDIRECTS) throw new Error('The page redirects too many times.')
      url = new URL(location, url)
      continue
    }
    const type = headers.get('content-type') ?? 'text/html'
    const problem = !response.ok
      ? `The page could not be read (HTTP ${status}).`
      : /^(text\/|application\/(json|xml|[\w.+-]*\+(json|xml)))/i.test(type)
        ? null
        : `There is no text at this address, but ${type}.`
    if (problem) {
      await response.body?.cancel()
      throw new Error(problem)
    }
    const text = decode(await readAll(response), type)
    if (!/html/i.test(type)) return { url: url.href, content: text }
    const title = /<title[^>]*>([^<]+)<\/title>/i.exec(text)?.[1]?.trim()
    return { url: url.href, ...(title ? { title: htmlToMarkdown(title) } : {}), content: htmlToMarkdown(withoutNoise(text)) }
  }
}

/** Fails for what is not on the web. */
async function checkPublic({ href, protocol, hostname }: URL, resolve: (host: string) => Promise<string[]>): Promise<void> {
  if (!/^https?:$/.test(protocol)) throw new Error(`${href} is not an http or https address.`)
  const host = hostname.replace(/^\[|\]$/g, '')
  // a name only a proxy can look up is asked of the proxy
  const addresses = isIP(host) ? [host] : await resolve(host).catch(() => [])
  if (/(^|\.)(localhost|local|lan|internal)\.?$/i.test(host) || addresses.some(isPrivate)) throw refused()
}

async function readAll({ body }: Response): Promise<Buffer> {
  const parts: Uint8Array[] = []
  let size = 0
  // leaving the loop ends the connection
  for await (const part of (body ?? []) as AsyncIterable<Uint8Array>) {
    size += part.length
    if (size > MAX_BYTES) throw new Error('The page is too large.')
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
