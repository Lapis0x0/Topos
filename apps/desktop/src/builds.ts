import { watch } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

/**
 * The builds the installed app runs (scripts/app.mjs puts them there): each
 * is a folder with the client, the host and the desktop main process, named
 * after its content, and `current.json` names the one to run. The app watches
 * that file, so a new build replaces the running one without a reinstall.
 */
export interface Build {
  id: string
  /** Names the desktop part alone: only when it differs must the app start again. */
  desktop: string
}

/** Where the parts of the build in `dir` are; the repository itself is laid out the same. */
export const partsOf = (dir: string) => ({
  dir,
  server: join(dir, 'apps/server/dist/main.mjs'),
  client: join(dir, 'apps/client/dist'),
})

/** The build to run, or undefined when there is none. */
export async function currentBuild(root: string): Promise<Build | undefined> {
  try {
    const { id, desktop } = JSON.parse(await readFile(join(root, 'current.json'), 'utf8')) as Partial<Build>
    return typeof id === 'string' && /^[\w-]+$/.test(id) && typeof desktop === 'string' ? { id, desktop } : undefined
  } catch {
    return undefined
  }
}

/**
 * Say which build the app was started from: its main process and preload script
 * stay in use, also after a newer page took over, so publishing must not clear it away.
 */
export async function claimBuild(root: string, id: string): Promise<void> {
  await mkdir(root, { recursive: true })
  await writeFile(join(root, 'running.json'), JSON.stringify({ id }) + '\n')
}

/** Call `listener` with the build to run each time another one is named. Returns a function that stops. */
export async function watchBuilds(root: string, running: string, listener: (build: Build) => void): Promise<() => void> {
  await mkdir(root, { recursive: true })
  let known = running
  const check = async () => {
    const build = await currentBuild(root)
    if (!build || build.id === known) return
    known = build.id
    listener(build)
  }
  // one look at a time: of two at once, the one with the older name could come last
  let looking = Promise.resolve()
  const look = () => (looking = looking.then(check))
  const watcher = watch(root, () => void look())
  // one may have been published while the app started
  await look()
  return () => watcher.close()
}
