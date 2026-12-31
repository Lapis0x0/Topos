import { describe, it, expect, beforeEach, vi } from 'vitest'
import { type App, type TFile, type TFolder, fileAt, folderAt, isFile } from '../../../../../platform/app.ts'

import { canAcceptDrop, resolveDrop } from './resolveDrop.ts'

const pathOfDropped = vi.fn<(file: File) => string>()

const createApp = ({
  entries = [],
  dragged = [],
}: {
  entries?: Array<TFile | TFolder>
  dragged?: string[]
} = {}): App => {
  const byPath = new Map(entries.map((entry) => [entry.path, entry]))
  return {
    vault: {
      getFileByPath: (path: string) => {
        const entry = byPath.get(path)
        return entry && isFile(entry) ? entry : null
      },
      getFolderByPath: (path: string) => {
        const entry = byPath.get(path)
        return entry && !isFile(entry) ? entry : null
      },
      pathOf: (absolutePath: string) => (absolutePath.startsWith('/vault/') ? absolutePath.slice('/vault/'.length) : null),
    },
    draggedPaths: () => dragged,
    isDragged: () => dragged.length > 0,
    pathOfDropped,
  } as unknown as App
}

type DroppedFixture = {
  file: File
  isDirectory: boolean
}

const createDataTransfer = ({
  types = [],
  data = {},
  dropped = [],
}: {
  types?: string[]
  data?: Record<string, string>
  dropped?: DroppedFixture[]
} = {}): DataTransfer =>
  ({
    types,
    files: dropped.map(({ file }) => file),
    items: dropped.map(({ file, isDirectory }) => ({
      kind: 'file',
      getAsFile: () => file,
      webkitGetAsEntry: () => ({ isDirectory }),
    })),
    getData: (type: string) => data[type] ?? '',
  }) as unknown as DataTransfer

const createDroppedFile = ({
  name,
  type = 'text/markdown',
  size = 10,
  path,
  isDirectory = false,
}: {
  name: string
  type?: string
  size?: number
  path?: string
  isDirectory?: boolean
}): DroppedFixture => {
  const file = { name, type, size } as unknown as File
  if (path !== undefined) {
    pathOfDropped.mockImplementation((candidate) => (candidate === file ? path : ''))
  }
  return { file, isDirectory }
}

beforeEach(() => {
  pathOfDropped.mockReset()
  pathOfDropped.mockReturnValue('')
})

describe('canAcceptDrop', () => {
  it('accepts an external file drag from its dataTransfer types', () => {
    expect(canAcceptDrop(createApp(), createDataTransfer({ types: ['Files'] }))).toBe(true)
  })

  it('accepts an internal drag, whose folder is only visible in the drag state', () => {
    const app = createApp({ dragged: ['Notes'] })

    // An internal drag carries no 'Files' type — recognising it from the
    // dataTransfer alone is exactly what used to make the hint inconsistent.
    expect(canAcceptDrop(app, createDataTransfer({ types: ['text/plain'] }))).toBe(true)
  })

  it('ignores a plain text drag', () => {
    expect(canAcceptDrop(createApp(), createDataTransfer({ types: ['text/plain', 'text/html'] }))).toBe(false)
  })
})

describe('resolveDrop', () => {
  it('resolves an internally dragged folder into a folder mentionable', () => {
    const folder = folderAt('Notes')
    const app = createApp({ entries: [folder], dragged: ['Notes'] })

    expect(resolveDrop(app, createDataTransfer())).toEqual({
      mentionables: [{ type: 'folder', folder }],
      files: [],
    })
  })

  it('resolves an externally dropped directory into a local-folder mentionable', () => {
    // 352 is the inode size macOS reports for a dropped directory. Reading
    // "size 0" as the directory signal is what sent a dropped folder down the
    // unsupported-attachment path.
    const dropped = createDroppedFile({
      name: '新建文件夹',
      type: '',
      size: 352,
      path: '/Users/me/新建文件夹',
      isDirectory: true,
    })

    expect(resolveDrop(createApp(), createDataTransfer({ dropped: [dropped] }))).toEqual({
      mentionables: [{ type: 'local-folder', path: '/Users/me/新建文件夹' }],
      files: [],
    })
  })

  it('resolves a directory dropped from inside the vault into the same mentionable an internal drag produces', () => {
    const folder = folderAt('Notes')
    const dropped = createDroppedFile({
      name: 'Notes',
      type: '',
      size: 352,
      path: '/vault/Notes',
      isDirectory: true,
    })

    expect(resolveDrop(createApp({ entries: [folder] }), createDataTransfer({ dropped: [dropped] }))).toEqual({
      mentionables: [{ type: 'folder', folder }],
      files: [],
    })
  })

  it('leaves an external file to the attachment flow', () => {
    const dropped = createDroppedFile({
      name: 'notes.md',
      path: '/Users/me/notes.md',
    })

    expect(resolveDrop(createApp(), createDataTransfer({ dropped: [dropped] }))).toEqual({
      mentionables: [],
      files: [dropped.file],
    })
  })

  it('does not duplicate an item reported by both the drag state and the dropped files', () => {
    const file = fileAt('Notes/note.md')
    const app = createApp({ entries: [file], dragged: ['Notes/note.md'] })
    const dropped = createDroppedFile({ name: 'note.md', path: '/vault/Notes/note.md' })

    expect(resolveDrop(app, createDataTransfer({ dropped: [dropped] })).mentionables).toEqual([{ type: 'file', file }])
  })
})
