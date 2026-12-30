import type { FileSink, SaveFileOptions } from '../../platform/types.ts'

/** The File System Access API, where the browser has it (Chromium, and so the desktop app); not in TypeScript's own types. */
interface SavePicker {
  showSaveFilePicker?(options: {
    suggestedName: string
    types?: { description: string; accept: Record<string, string[]> }[]
  }): Promise<{ name: string; createWritable(): Promise<FileSystemWritableFileStream> }>
}

const TYPES: Record<string, string> = { png: 'image/png', pdf: 'application/pdf' }
const typeOf = (extension: string) => TYPES[extension] ?? 'application/octet-stream'

/**
 * Ask where to save a file and write it there. A browser that cannot ask puts
 * it with the downloads once it is whole. Null when the person cancelled.
 */
export async function saveFile({ suggestedName, filters = [] }: SaveFileOptions): Promise<FileSink | null> {
  const picker = window as SavePicker
  if (!picker.showSaveFilePicker) return download(suggestedName)
  try {
    const handle = await picker.showSaveFilePicker({
      suggestedName,
      types: filters.map(({ name, extensions }) => ({
        description: name,
        accept: Object.fromEntries(extensions.map((extension) => [typeOf(extension), [`.${extension}`]])),
      })),
    })
    const file = await handle.createWritable()
    return {
      name: handle.name,
      write: (chunk) => file.write(chunk.slice()),
      close: () => file.close(),
      abort: () => file.abort(),
    }
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return null
    throw error
  }
}

function download(name: string): FileSink {
  let parts: Uint8Array<ArrayBuffer>[] = []
  return {
    name,
    write: async (chunk) => void parts.push(chunk.slice()),
    close: async () => {
      const url = URL.createObjectURL(new Blob(parts, { type: typeOf(name.split('.').pop()!) }))
      const link = document.createElement('a')
      link.href = url
      link.download = name
      link.click()
      // the browser has read it by then
      setTimeout(() => URL.revokeObjectURL(url), 60_000)
    },
    abort: async () => {
      parts = []
    },
  }
}
