import { describe, it, expect, vi } from 'vitest'
import { fileAt, folderAt, type App, type TFile, type TFolder } from '../platform/app.ts'

import { MENTION_SEARCHABLE_EXTENSIONS, fuzzySearch, fuzzySearchFolders } from './fuzzy-search.ts'

describe('MENTION_SEARCHABLE_EXTENSIONS', () => {
  it('includes conservative text formats for @ file mentions', () => {
    for (const extension of ['canvas', 'base', 'json', 'yaml', 'yml', 'txt']) {
      expect(MENTION_SEARCHABLE_EXTENSIONS.has(extension)).toBe(true)
    }
  })
})

const makeFile = (path: string): TFile => ({ ...fileAt(path), mtime: Date.now() })

function makeApp(files: TFile[], folders: TFolder[]): App {
  return {
    workspace: {
      getActiveFile: vi.fn().mockReturnValue(null),
      getOpenFiles: vi.fn().mockReturnValue([]),
    },
    vault: {
      getFiles: vi.fn().mockReturnValue(files),
      getFolders: vi.fn().mockReturnValue(folders),
    },
  } as unknown as App
}

describe('fuzzySearch / fuzzySearchFolders', () => {
  it('offers every searchable file and folder of the vault', () => {
    const noteFile = makeFile('Notes/todo.md')
    const app = makeApp([noteFile], [folderAt('Projects')])

    expect(fuzzySearch(app, '').some((item) => item.type === 'file')).toBe(true)
    expect(fuzzySearchFolders(app, '').map((item) => item.folder.path)).toEqual(['Projects'])
  })
})

// `.yoloboard` isn't in the static MENTION_SEARCHABLE_EXTENSIONS list, so a
// page that opens it has its extension unioned in per call instead.
describe('fuzzySearch extraSearchableExtensions', () => {
  it('excludes a module-owned extension by default', () => {
    const boardFile = makeFile('Boards/Reading Notes.yoloboard')
    const app = makeApp([boardFile], [])

    const results = fuzzySearch(app, '')

    expect(results.some((item) => item.type === 'file' && item.file.path === boardFile.path)).toBe(false)
  })

  it('includes a module-owned extension when passed as extraSearchableExtensions', () => {
    const boardFile = makeFile('Boards/Reading Notes.yoloboard')
    const noteFile = makeFile('Notes/todo.md')
    const app = makeApp([boardFile, noteFile], [])

    const results = fuzzySearch(app, '', ['yoloboard'])

    expect(results.some((item) => item.type === 'file' && item.file.path === boardFile.path)).toBe(true)
    expect(results.some((item) => item.type === 'file' && item.file.path === noteFile.path)).toBe(true)
  })

  it('does not mutate the shared MENTION_SEARCHABLE_EXTENSIONS constant', () => {
    const boardFile = makeFile('Boards/Reading Notes.yoloboard')
    const app = makeApp([boardFile], [])

    fuzzySearch(app, '', ['yoloboard'])

    expect(MENTION_SEARCHABLE_EXTENSIONS.has('yoloboard')).toBe(false)
  })
})
