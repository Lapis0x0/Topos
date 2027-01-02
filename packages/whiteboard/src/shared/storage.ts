import type { Context } from '@topos/cordis'
import { dirname, isToposError } from '@topos/core/shared'
import type { PrivateScope } from '../platform/types.ts'

/**
 * Files of the whiteboard's own, in a hidden folder of the vault, on the
 * host's disk. Not in the browser's storage: the desktop app serves the client
 * from another port, so another origin, each time it starts.
 */
export function createPrivateScope(ctx: Pick<Context, 'fs'>, folder: string): PrivateScope {
  const path = (key: string) => (key === '' ? folder : `${folder}/${key}`)
  const key = (at: string) => at.slice(folder.length + 1)
  const read = async (name: string): Promise<Uint8Array | null> => {
    try {
      return await ctx.fs.read(path(name))
    } catch (error) {
      if (isToposError(error, 'NOT_FOUND')) return null
      throw error
    }
  }
  const readText = async (name: string) => {
    const bytes = await read(name)
    return bytes && new TextDecoder().decode(bytes)
  }
  const writeText = (name: string, value: string) => ctx.fs.write(path(name), new TextEncoder().encode(value))
  const remove = async (name: string) => {
    try {
      await ctx.fs.remove(path(name))
      return true
    } catch (error) {
      if (isToposError(error, 'NOT_FOUND')) return false
      throw error
    }
  }
  return {
    readText,
    readBinary: async (name) => {
      const bytes = await read(name)
      // a copy, as a Node buffer is a part of a larger one
      return bytes && new Uint8Array(bytes).buffer
    },
    readJson: async <T>(name: string) => {
      const text = await readText(name)
      return text === null ? null : (JSON.parse(text) as T)
    },
    writeText,
    writeBinary: (name, value) => ctx.fs.write(path(name), new Uint8Array(value)),
    writeJson: (name, value) => writeText(name, JSON.stringify(value)),
    listEntries: async (name = '') => {
      const inside = (await ctx.fs.list(path(name))).filter((entry) => dirname(entry.path) === path(name))
      return {
        files: inside.filter((entry) => entry.kind === 'file').map((entry) => key(entry.path)),
        folders: inside.filter((entry) => entry.kind === 'directory').map((entry) => key(entry.path)),
      }
    },
    removeFile: remove,
    remove: async (name) => void (await remove(name)),
  }
}
