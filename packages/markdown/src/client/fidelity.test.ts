import { copyFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Context } from '@topos/cordis'
import { coreHost } from '@topos/core/host'
import { RemoteClient, RemoteFileSystem } from '@topos/core/client'
import { openMarkdownFile, saveMarkdownFile } from '@topos/markdown-editor'

/**
 * End-to-end fidelity: a Markdown file read through the client file system
 * (over a real WebSocket to a real host) and written back the way the
 * Markdown view does it is byte for byte the file on disk; one edited word
 * changes only that word.
 */

const fixtures = resolve(import.meta.dirname, '../../../../vendor/markdown-editor/fixtures/roundtrip')
const files = ['corpus.md', 'crlf-bom.md']
const TOKEN = 'fidelity'

describe('Markdown fidelity through the host', () => {
  let dir: string
  let host: Context
  let hostFiber: { dispose(): unknown }
  let client: Context
  let clientFiber: { dispose(): unknown }

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'topos-fidelity-'))
    for (const file of files) await copyFile(join(fixtures, file), join(dir, file))
    await writeFile(join(dir, 'mixed.md'), 'one\r\ntwo\nthree\r\n')
    host = new Context()
    hostFiber = host.use(coreHost, { vault: dir, port: 0, token: TOKEN })
    await hostFiber
    for (let i = 0; i < 200 && !(host.get('server', false)?.port ?? 0); i++) await new Promise((r) => setTimeout(r, 10))
    client = new Context()
    clientFiber = client.use((ctx: Context) => {
      ctx.use(RemoteClient, { url: host.server.url, token: TOKEN })
      ctx.use(RemoteFileSystem)
    })
    await clientFiber
    for (let i = 0; i < 200 && !client.get('fs', false); i++) await new Promise((r) => setTimeout(r, 10))
  })

  afterAll(async () => {
    await clientFiber.dispose()
    await hostFiber.dispose()
    await rm(dir, { recursive: true, force: true })
  })

  it.each([...files, 'mixed.md'])('%s: open and save without editing writes the same bytes', async (name) => {
    const original = new Uint8Array(await readFile(join(dir, name)))
    const file = openMarkdownFile(await client.fs.read(name))
    await client.fs.write(name, saveMarkdownFile(file.text, file))
    expect(Buffer.compare(await readFile(join(dir, name)), original)).toBe(0)
  })

  it('an edited word changes only that word', async () => {
    const name = 'corpus.md'
    const before = await readFile(join(dir, name), 'utf8')
    const file = openMarkdownFile(await client.fs.read(name))
    const word = /\b[A-Za-z]{5,}\b/.exec(file.text)![0]
    const edited = file.text.replace(word, word.toUpperCase())
    await client.fs.write(name, saveMarkdownFile(edited, file))
    const after = await readFile(join(dir, name), 'utf8')
    expect(after).toBe(before.replace(word, word.toUpperCase()))
  })

  it('an edit keeps the BOM and the CRLF line endings', async () => {
    const name = 'crlf-bom.md'
    const raw = new Uint8Array(await readFile(join(dir, name)))
    expect([...raw.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
    const file = openMarkdownFile(await client.fs.read(name))
    await client.fs.write(name, saveMarkdownFile(file.text + 'added\n', file))
    const after = new Uint8Array(await readFile(join(dir, name)))
    expect([...after.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
    expect(new TextDecoder().decode(after).endsWith('added\r\n')).toBe(true)
  })
})
