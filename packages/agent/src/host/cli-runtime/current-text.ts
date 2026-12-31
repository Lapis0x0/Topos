import { readFile, stat } from 'node:fs/promises'

const MAX_FILE_SIZE_BYTES = 2 * 1024 * 1024

export type CurrentFileText = { state: 'absent' } | { state: 'text'; text: string } | { state: 'unreadable' }

/**
 * A file's current text on the disk, for the runtimes that compare it with
 * what an agent is about to change or has just changed. A large file, one
 * that is no text and one that cannot be read are all `unreadable`: callers
 * do without the text.
 */
export const readNativeCurrentText = async (absolutePath: string): Promise<CurrentFileText> => {
  try {
    const info = await stat(absolutePath)
    if (!info.isFile() || info.size > MAX_FILE_SIZE_BYTES) return { state: 'unreadable' }
    const bytes = await readFile(absolutePath)
    // no UTF-8 text holds a NUL byte
    return bytes.includes(0) ? { state: 'unreadable' } : { state: 'text', text: new TextDecoder().decode(bytes) }
  } catch (error) {
    return (error as { code?: unknown }).code === 'ENOENT' ? { state: 'absent' } : { state: 'unreadable' }
  }
}
