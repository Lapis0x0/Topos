import { describe, expect, it, vi } from 'vitest'
import { fetchWebImage, isLocalAddress } from './web-images.ts'

// addresses, not names: nothing here asks a name server
const SITE = 'http://93.184.215.14'

describe('images on the web', () => {
  it('knows the addresses of this computer and its network', () => {
    const local = ['127.0.0.1', '10.1.2.3', '192.168.0.9', '172.20.0.1', '169.254.169.254', '::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1']
    expect(local.filter((address) => !isLocalAddress(address))).toEqual([])
    expect(['93.184.215.14', '172.32.0.1', '2606:4700::1'].filter(isLocalAddress)).toEqual([])
  })

  it('are fetched, through redirects', async () => {
    const answers = [
      new Response(null, { status: 302, headers: { location: '/b.png' } }),
      new Response(new Uint8Array([1, 2]), { headers: { 'content-type': 'image/png' } }),
    ]
    const get = vi.fn(async () => answers.shift()!)
    expect(await fetchWebImage(`${SITE}/a.png`, get as unknown as typeof fetch)).toEqual({
      contentType: 'image/png',
      body: new Uint8Array([1, 2]),
    })
    expect(get.mock.calls.map(([url]: unknown[]) => String(url))).toEqual([`${SITE}/a.png`, `${SITE}/b.png`])
  })

  it('are nothing else: not a page, not a file, not something on this network, also after a redirect', async () => {
    const page = (async () => new Response('<html>', { headers: { 'content-type': 'text/html' } })) as unknown as typeof fetch
    await expect(fetchWebImage(`${SITE}/a`, page)).rejects.toThrow('not an image')
    const none = vi.fn() as unknown as typeof fetch
    await expect(fetchWebImage('file:///etc/passwd', none)).rejects.toThrow('not a web address')
    await expect(fetchWebImage('http://127.0.0.1:3080/files/a.png', none)).rejects.toThrow('not on the public web')
    expect(none).not.toHaveBeenCalled()
    const inward = (async () =>
      new Response(null, { status: 302, headers: { location: 'http://10.0.0.1/a.png' } })) as unknown as typeof fetch
    await expect(fetchWebImage(`${SITE}/a`, inward)).rejects.toThrow('not on the public web')
  })
})
