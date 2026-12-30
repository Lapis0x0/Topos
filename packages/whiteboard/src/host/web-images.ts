import { lookup } from 'node:dns/promises'
import { BlockList, isIP } from 'node:net'
import { ToposError } from '@topos/core/host'

/** The largest image fetched; the board leaves a larger one to the browser (stores/remoteImages.ts). */
const MAX_BYTES = 16 * 1024 * 1024
const TIMEOUT_MS = 20_000
const MAX_REDIRECTS = 5

/** Addresses of this computer and of the network it is in. */
const LOCAL = new BlockList()
for (const [network, bits] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.168.0.0', 16],
] as const)
  LOCAL.addSubnet(network, bits, 'ipv4')
for (const [network, bits] of [
  ['::', 127],
  ['fc00::', 7],
  ['fe80::', 10],
] as const)
  LOCAL.addSubnet(network, bits, 'ipv6')

export function isLocalAddress(address: string): boolean {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address)
  if (mapped) return LOCAL.check(mapped[1]!, 'ipv4')
  return LOCAL.check(address, isIP(address) === 6 ? 'ipv6' : 'ipv4')
}

/** Rejects an address that is not one on the public web: a board is a document, and may come from someone else. */
async function checkPublic(url: URL): Promise<void> {
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new ToposError('INVALID_PATH', `not a web address: ${url.protocol}`)
  const host = url.hostname.replace(/^\[|\]$/g, '')
  const addresses = isIP(host) ? [host] : (await lookup(host, { all: true })).map((entry) => entry.address)
  if (addresses.some(isLocalAddress)) throw new ToposError('INVALID_PATH', `not on the public web: ${host}`)
}

/** An image on the public web. Rejects for anything else that is there. */
export async function fetchWebImage(
  address: string,
  fetchUrl: typeof fetch = fetch,
): Promise<{ contentType: string | null; body: Uint8Array }> {
  const signal = AbortSignal.timeout(TIMEOUT_MS)
  let url = new URL(address)
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    await checkPublic(url)
    const response = await fetchUrl(url, { redirect: 'manual', signal, headers: { accept: 'image/*' } })
    const next = response.headers.get('location')
    if (response.status >= 300 && response.status < 400 && next !== null) {
      await response.body?.cancel()
      url = new URL(next, url)
      continue
    }
    const contentType = response.headers.get('content-type')
    if (!response.ok || (contentType !== null && !/^image\//i.test(contentType))) {
      await response.body?.cancel()
      throw new Error(response.ok ? `not an image: ${contentType}` : `the site answered ${response.status}`)
    }
    return { contentType, body: await readUpTo(response, MAX_BYTES) }
  }
  throw new Error('redirected too many times')
}

async function readUpTo(response: Response, most: number): Promise<Uint8Array> {
  const parts: Uint8Array[] = []
  let size = 0
  for await (const part of response.body ?? []) {
    size += part.byteLength
    if (size > most) throw new Error('the image is too large')
    parts.push(part)
  }
  return new Uint8Array(Buffer.concat(parts))
}
