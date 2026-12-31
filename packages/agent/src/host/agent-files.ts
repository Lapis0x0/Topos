import type { FileSystem } from '@topos/core/host'
import type { AgentFiles } from '../core/cli-runtime/cli-host.ts'

const encoder = new TextEncoder()
const decoder = new TextDecoder()

/** JSON files in `folder` of the vault, written one after another. */
export function agentFiles(fs: FileSystem, folder: string): AgentFiles {
  const tails = new Map<string, Promise<unknown>>()
  return {
    async read(name) {
      await tails.get(name)
      const path = `${folder}/${name}`
      return (await fs.stat(path)) ? JSON.parse(decoder.decode(await fs.read(path))) : null
    },
    write(name, value) {
      const data = encoder.encode(`${JSON.stringify(value, null, 2)}\n`)
      const task = (tails.get(name) ?? Promise.resolve()).then(() => fs.write(`${folder}/${name}`, data))
      tails.set(
        name,
        task.catch(() => undefined),
      )
      return task
    },
  }
}
