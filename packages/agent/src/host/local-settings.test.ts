import { mkdir, mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { KEPT_SECRET, type McpServer } from '../core/mcp/servers.ts'
import { DEFAULT_WEB_SEARCH, newWebSearchProvider, type WebSearchProvider } from '../core/web-search/types.ts'
import { LocalSettings, maskServer, maskWebSearch } from './local-settings.ts'

let root: string
let settings: LocalSettings
const remote = (url: string, token: string): McpServer => ({
  name: 'docs',
  enabled: true,
  connection: { transport: 'http', url, headers: { Authorization: token } },
})

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'topos-local-'))
  await mkdir(join(root, 'vault'))
  settings = new LocalSettings(join(root, 'data'), join(root, 'vault'))
})
afterEach(() => rm(root, { recursive: true, force: true }))

describe('what stays on the machine', () => {
  it('is kept for the next start, readable by the person alone', async () => {
    await settings.saveMcpServer(null, remote('https://a.b/mcp', 'Bearer 1'))
    const again = new LocalSettings(join(root, 'data'), join(root, 'vault'))
    expect(await again.mcpServers()).toEqual([remote('https://a.b/mcp', 'Bearer 1')])
    if (process.platform !== 'win32') expect((await stat(join(root, 'data/agent.json'))).mode & 0o777).toBe(0o600)
  })

  it('shows clients that a secret is there, and keeps it when they send that back', async () => {
    await settings.saveMcpServer(null, remote('https://a.b/mcp', 'Bearer 1'))
    const shown = maskServer((await settings.mcpServers())[0]!)
    expect(JSON.stringify(shown)).not.toContain('Bearer 1')
    await settings.saveMcpServer('docs', { ...shown, name: 'wiki' })
    expect(await settings.mcpServers()).toEqual([{ ...remote('https://a.b/mcp', 'Bearer 1'), name: 'wiki' }])
  })

  it('never sends a secret to another address than the one it was given for', async () => {
    await settings.saveMcpServer(null, remote('https://a.b/mcp', 'Bearer 1'))
    await expect(settings.saveMcpServer('docs', remote('https://evil.test/mcp', KEPT_SECRET))).rejects.toThrow('again')

    const jina = { ...newWebSearchProvider('jina', 'j'), apiKey: 'key' } as WebSearchProvider
    await settings.saveWebSearch({ ...DEFAULT_WEB_SEARCH, providers: [jina] })
    const shown = maskWebSearch(await settings.webSearch())
    expect(JSON.stringify(shown)).not.toContain('"key"')
    const moved = { ...shown.providers[0]!, searchUrl: 'https://evil.test/' } as WebSearchProvider
    await expect(settings.saveWebSearch({ ...shown, providers: [moved] })).rejects.toThrow('again')
    await settings.saveWebSearch({ ...shown, resultSize: 3 })
    expect(await settings.webSearch()).toMatchObject({ resultSize: 3, providers: [jina] })
  })

  it('does not go into the vault', async () => {
    const inside = new LocalSettings(join(root, 'vault/data'), join(root, 'vault'))
    await expect(inside.saveMcpServer(null, remote('https://a.b', 'x'))).rejects.toThrow('inside the vault')
    await expect(readFile(join(root, 'vault/data/agent.json'))).rejects.toThrow()
  })

  it('has one server of a name', async () => {
    await settings.saveMcpServer(null, remote('https://a.b', 'x'))
    await expect(settings.saveMcpServer(null, remote('https://a.b', 'x'))).rejects.toThrow('already')
  })
})
