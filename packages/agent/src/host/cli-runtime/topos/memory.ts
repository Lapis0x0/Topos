import type { FileSystem } from '@topos/core/host'
import { DEFAULT_ASSISTANT, type Assistant } from '../../../core/assistants/types.ts'

/** What the assistants remember: notes of the vault, which the person can read and change. */
const MEMORY_FOLDER = 'Topos/memory'
const INDEX = 'MEMORY.md'

export interface Memory {
  /** The folder all assistants share, and the assistant's own. */
  folders: { global: string; own: string }
  /** Their indexes, `null` where there is none yet. */
  global: string | null
  own: string | null
}

export async function readMemory(fs: FileSystem, assistant: Assistant, all: readonly Assistant[]): Promise<Memory> {
  const folders = { global: `${MEMORY_FOLDER}/global`, own: `${MEMORY_FOLDER}/${folderNameOf(assistant, all)}` }
  const read = async (folder: string) => {
    const path = `${folder}/${INDEX}`
    if ((await fs.stat(path))?.kind !== 'file') return null
    return new TextDecoder().decode(await fs.read(path)).trim() || null
  }
  const [global, own] = await Promise.all([read(folders.global), read(folders.own)])
  return { folders, global, own }
}

/** Named after the assistant; of several with one name, the later ones get a number. */
export function folderNameOf(assistant: Assistant, all: readonly Assistant[]): string {
  const plain = ({ name, id }: Assistant) => {
    const safe = (name || DEFAULT_ASSISTANT.name)
      .replace(/[\\/:*?"<>|]/g, '_')
      .replace(/\s+/g, ' ')
      .replace(/^\.+/, '')
      .trim()
    return safe.toLowerCase() === 'global' ? 'global (assistant)' : safe || id
  }
  const name = plain(assistant)
  const before = all
    .filter((other) => plain(other).toLowerCase() === name.toLowerCase())
    .sort((a, b) => a.id.localeCompare(b.id))
    .findIndex(({ id }) => id === assistant.id)
  return before > 0 ? `${name} (${before + 1})` : name
}
