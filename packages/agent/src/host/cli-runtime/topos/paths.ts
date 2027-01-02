import { realpath } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'

/** A path the model gave, as it is on the disk. */
export interface Target {
  absolute: string
  /** In the vault, where every note is: its path there. `null` for anything else, Topos's own folder included. */
  vaultPath: string | null
}

/** Topos's settings and sessions: a file in there is not one of the person's. */
const OWN_FOLDER = '.topos'

/** Looks a path up, following links: what is reached through one counts as where it is. */
export async function resolveTarget(vault: string, given: unknown): Promise<Target> {
  if (typeof given !== 'string' || given.trim() === '') throw new Error('"path" is required.')
  const path = given.trim()
  const absolute = resolve(vault, path === '~' || path.startsWith('~/') ? join(homedir(), path.slice(1)) : path)
  const real = await realPathOf(absolute)
  const inside = relative(await realpath(vault), real)
  const outside = inside === '..' || inside.startsWith(`..${sep}`) || isAbsolute(inside)
  const vaultPath = inside.split(sep).join('/')
  const own = vaultPath.toLowerCase() === OWN_FOLDER || vaultPath.toLowerCase().startsWith(`${OWN_FOLDER}/`)
  return { absolute: real, vaultPath: outside || own ? null : vaultPath }
}

/** The path with its links followed, as far as it is there. */
async function realPathOf(path: string): Promise<string> {
  try {
    return await realpath(path)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    const parent = dirname(path)
    return parent === path ? path : join(await realPathOf(parent), path.slice(parent.length))
  }
}
