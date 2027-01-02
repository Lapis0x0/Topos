import { existsSync, type Dirent } from 'node:fs'
import { mkdir, readdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import type { Bounds } from './bounds.ts'

/**
 * The vaults the desktop app knows, kept in its own settings file (not in
 * any vault): which were opened and when, and a short summary of each for
 * the vault manager's cards. Plain Node, no Electron, so it can be tested.
 */

export interface VaultRecord {
  path: string
  /** When it was last opened, ISO 8601. */
  opened: string
  /** Markdown notes in it, as counted when it was last opened or closed. */
  notes?: number
  /** Title of the note edited last, from the same count. */
  recent?: string
}

export interface DesktopSettings {
  /** The vault opened last, opened again at start when it still exists. */
  vault?: string
  vaults?: VaultRecord[]
  /** Light or dark, as the vault opened last asked; absent follows the system. */
  scheme?: 'light' | 'dark'
  /** Where the settings' window was last. */
  settingsWindow?: Bounds
}

/** A vault as the manager shows it. */
export interface VaultEntry extends VaultRecord {
  name: string
  /** Its folder is no longer there. */
  missing: boolean
}

export async function readSettings(file: string): Promise<DesktopSettings> {
  const text = await readFile(file, 'utf8').catch(() => undefined)
  if (text === undefined) return {}
  try {
    return migrate(JSON.parse(text) as DesktopSettings)
  } catch {
    // the next change would write over it: what can still be read in it is kept beside
    await rename(file, `${file}.broken`).catch(() => {})
    return {}
  }
}

export async function writeSettings(file: string, settings: DesktopSettings): Promise<void> {
  await mkdir(dirname(file), { recursive: true })
  // put in place whole: the app may quit at any moment
  const draft = `${file}.tmp`
  await writeFile(draft, JSON.stringify(settings, null, 2) + '\n')
  await rename(draft, file)
}

/** Changes to the settings in `file`, one after another, so that each builds on the one before. */
export function settingsUpdater(file: () => string) {
  let last: Promise<unknown> = Promise.resolve()
  return (change: (settings: DesktopSettings) => DesktopSettings): Promise<void> => {
    const next = last.then(async () => writeSettings(file(), change(await readSettings(file()))))
    last = next.catch(() => {})
    return next
  }
}

/** Settings from before the vault list kept only `vault`: it becomes the first entry. */
export function migrate(settings: DesktopSettings): DesktopSettings {
  if (settings.vaults || !settings.vault) return settings
  return { ...settings, vaults: [{ path: settings.vault, opened: new Date(0).toISOString() }] }
}

const list = (settings: DesktopSettings) => settings.vaults ?? []

/** `path` was opened `now`: it moves to the front and becomes the one opened at start. */
export function recordOpened(settings: DesktopSettings, path: string, now: Date): DesktopSettings {
  const known = list(settings).find((vault) => vault.path === path)
  const others = list(settings).filter((vault) => vault.path !== path)
  return { ...settings, vault: path, vaults: [{ ...known, path, opened: now.toISOString() }, ...others] }
}

export function recordSummary(settings: DesktopSettings, path: string, summary: Summary): DesktopSettings {
  return { ...settings, vaults: list(settings).map((vault) => (vault.path === path ? { ...vault, ...summary } : vault)) }
}

/** Take `path` off the list (its folder is not touched). */
export function forget(settings: DesktopSettings, path: string): DesktopSettings {
  return {
    ...settings,
    vault: settings.vault === path ? undefined : settings.vault,
    vaults: list(settings).filter((vault) => vault.path !== path),
  }
}

/** A vault whose folder moved: the entry follows it to `to`. */
export function relocate(settings: DesktopSettings, from: string, to: string): DesktopSettings {
  const vaults = list(settings)
    .filter((vault) => vault.path !== to)
    .map((vault) => (vault.path === from ? { ...vault, path: to } : vault))
  return { ...settings, vault: settings.vault === from ? to : settings.vault, vaults }
}

/** The list for the manager: most recently opened first, each with its name and whether it is still there. */
export function entries(settings: DesktopSettings, exists: (path: string) => boolean = existsSync): VaultEntry[] {
  return [...list(settings)]
    .sort((a, b) => b.opened.localeCompare(a.opened))
    .map((vault) => ({ ...vault, name: basename(vault.path), missing: !exists(vault.path) }))
}

export interface Summary {
  notes: number
  recent?: string
}

/** Folders that are not notes: app settings, version control, dependencies. */
const SKIP = (name: string) => name.startsWith('.') || name === 'node_modules'

/**
 * Count the Markdown notes under `root` and find the one edited last. Stops
 * looking after `limit` entries, so a huge folder costs a bounded time; the
 * count is then a lower bound.
 */
export async function summarize(root: string, limit = 20_000): Promise<Summary> {
  let notes = 0
  let seen = 0
  let newest: { name: string; time: number } | undefined
  const walk = async (dir: string): Promise<void> => {
    let names: Dirent[]
    try {
      names = await readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of names) {
      if (++seen > limit) return
      const path = join(dir, entry.name)
      if (entry.isDirectory()) {
        if (!SKIP(entry.name)) await walk(path)
      } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) {
        notes++
        const time = (await stat(path).catch(() => undefined))?.mtimeMs ?? 0
        if (!newest || time > newest.time) newest = { name: entry.name.slice(0, -3), time }
      }
    }
  }
  await walk(root)
  return newest ? { notes, recent: newest.name } : { notes }
}
