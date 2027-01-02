import { mkdir, mkdtemp, readFile, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  entries,
  forget,
  migrate,
  readSettings,
  recordOpened,
  recordSummary,
  relocate,
  settingsUpdater,
  summarize,
  writeSettings,
  type DesktopSettings,
} from './vaults.ts'

const at = (iso: string) => new Date(iso)

describe('the vault list', () => {
  it('turns the single last vault of older settings into the first entry', () => {
    expect(migrate({ vault: '/a' })).toEqual({ vault: '/a', vaults: [{ path: '/a', opened: new Date(0).toISOString() }] })
    expect(migrate({ vault: '/a', vaults: [] })).toEqual({ vault: '/a', vaults: [] })
  })

  it('moves a vault to the front when opened, keeping its summary', () => {
    let settings: DesktopSettings = {}
    settings = recordOpened(settings, '/a', at('2026-12-01T00:00:00Z'))
    settings = recordSummary(settings, '/a', { notes: 3, recent: 'Note' })
    settings = recordOpened(settings, '/b', at('2026-12-02T00:00:00Z'))
    settings = recordOpened(settings, '/a', at('2026-12-03T00:00:00Z'))
    expect(settings.vault).toBe('/a')
    expect(settings.vaults).toEqual([
      { path: '/a', opened: '2026-12-03T00:00:00.000Z', notes: 3, recent: 'Note' },
      { path: '/b', opened: '2026-12-02T00:00:00.000Z' },
    ])
  })

  it('forgets a vault, and no longer opens it at start', () => {
    const settings = recordOpened(recordOpened({}, '/a', at('2026-12-01')), '/b', at('2026-12-02'))
    expect(forget(settings, '/b')).toEqual({ vault: undefined, vaults: [settings.vaults![1]] })
  })

  it('follows a vault to where its folder went', () => {
    const settings = recordSummary(recordOpened({}, '/old', at('2026-12-01')), '/old', { notes: 2 })
    expect(relocate(settings, '/old', '/new')).toEqual({
      vault: '/new',
      vaults: [{ path: '/new', opened: '2026-12-01T00:00:00.000Z', notes: 2 }],
    })
  })

  it('lists the most recent first, named by folder, marking the missing', () => {
    const settings: DesktopSettings = {
      vaults: [
        { path: '/notes/Old', opened: '2026-01-01T00:00:00.000Z' },
        { path: '/notes/New', opened: '2026-12-01T00:00:00.000Z' },
      ],
    }
    expect(entries(settings, (path) => path !== '/notes/Old').map(({ name, missing }) => [name, missing])).toEqual([
      ['New', false],
      ['Old', true],
    ])
  })
})

describe('settings on disk', () => {
  let dir: string | undefined
  afterEach(() => (dir ? rm(dir, { recursive: true, force: true }) : undefined))

  it('reads what it wrote, and an empty list when there is no file', async () => {
    dir = await mkdtemp(join(tmpdir(), 'topos-desktop-'))
    const file = join(dir, 'sub', 'topos-desktop.json')
    expect(await readSettings(file)).toEqual({})
    const settings = recordOpened({}, '/a', at('2026-12-01'))
    await writeSettings(file, settings)
    expect(await readSettings(file)).toEqual(settings)
  })

  it('sets a broken file aside and starts with an empty list', async () => {
    dir = await mkdtemp(join(tmpdir(), 'topos-desktop-'))
    const file = join(dir, 'topos-desktop.json')
    await writeFile(file, '{"vaults": [{"path": "/a"')
    expect(await readSettings(file)).toEqual({})
    await writeSettings(file, recordOpened({}, '/b', at('2026-12-01')))
    expect((await readSettings(file)).vault).toBe('/b')
    expect(await readFile(`${file}.broken`, 'utf8')).toContain('"/a"')
  })

  it('keeps every one of several changes made at once, and is whole whenever it is read', async () => {
    dir = await mkdtemp(join(tmpdir(), 'topos-desktop-'))
    const file = join(dir, 'topos-desktop.json')
    const update = settingsUpdater(() => file)
    await update((settings) => recordOpened(settings, '/0', at('2026-12-01')))
    let changing = true
    const changes = Promise.all(
      Array.from({ length: 30 }, (_, index) => update((settings) => recordOpened(settings, `/${index}`, at('2026-12-01')))),
    ).finally(() => (changing = false))
    while (changing) JSON.parse(await readFile(file, 'utf8'))
    await changes
    expect((await readSettings(file)).vaults).toHaveLength(30)
  })

  it('counts the notes and finds the one edited last, skipping hidden folders', async () => {
    dir = await mkdtemp(join(tmpdir(), 'topos-vault-'))
    await mkdir(join(dir, 'sub'))
    await mkdir(join(dir, '.obsidian'))
    await writeFile(join(dir, 'Old.md'), '#')
    await writeFile(join(dir, 'sub', 'Latest.md'), '#')
    await writeFile(join(dir, 'picture.png'), '')
    await writeFile(join(dir, '.obsidian', 'Hidden.md'), '#')
    await utimes(join(dir, 'Old.md'), at('2026-01-01'), at('2026-01-01'))
    await utimes(join(dir, 'sub', 'Latest.md'), at('2026-12-01'), at('2026-12-01'))
    expect(await summarize(dir)).toEqual({ notes: 2, recent: 'Latest' })
    expect(await summarize(join(dir, 'nowhere'))).toEqual({ notes: 0 })
  })
})
