import { describe, it, expect } from 'vitest'

import { type App, fileAt, folderAt, parentPath } from '../platform/app.ts'
import type { ProjectScope } from '../types/project.types.ts'

import { resolveProjectInstructionFilePaths, resolveProjectInstructionTarget } from './project-instructions.ts'

/** A vault of these files, with the folders their paths imply. */
function createApp(files: string[]): App {
  const folders = new Set([''])
  for (const file of files) {
    for (let folder = parentPath(file); folder !== ''; folder = parentPath(folder)) folders.add(folder)
  }
  return {
    vault: {
      getFileByPath: (path: string) => (files.includes(path) ? fileAt(path) : null),
      getFolderByPath: (path: string) => (folders.has(path) ? folderAt(path) : null),
    },
  } as unknown as App
}

const scope = (overrides: Partial<ProjectScope>): ProjectScope => ({
  enabled: true,
  include: [],
  exclude: [],
  ...overrides,
})

const ROOT_FILES = ['AGENTS.md', 'CLAUDE.md']

describe('resolveProjectInstructionFilePaths', () => {
  it('lists only the vault root files, AGENTS.md first, when include is empty', () => {
    const app = createApp(['projects/web/CLAUDE.md'])
    expect(resolveProjectInstructionFilePaths(app, scope({ exclude: ['secrets'] }))).toEqual(ROOT_FILES)
  })

  it('cascades from vault root through each ancestor of the include directory', () => {
    const app = createApp(['projects/web/notes.md'])
    expect(resolveProjectInstructionFilePaths(app, scope({ include: ['projects/web'] }))).toEqual([
      ...ROOT_FILES,
      'projects/AGENTS.md',
      'projects/CLAUDE.md',
      'projects/web/AGENTS.md',
      'projects/web/CLAUDE.md',
    ])
  })

  it('treats a file include by walking to its parent directory', () => {
    const app = createApp(['projects/web/notes/topic.md'])
    const paths = resolveProjectInstructionFilePaths(app, scope({ include: ['projects/web/notes/topic.md'] }))
    expect(paths).toContain('projects/web/AGENTS.md')
    expect(paths).toContain('projects/web/notes/AGENTS.md')
    expect(paths).not.toContain('projects/web/notes/topic.md/AGENTS.md')
  })

  it('dedupes shared ancestors across multiple includes and preserves include order', () => {
    const app = createApp(['projects/a/x.md', 'projects/b/y.md'])
    const paths = resolveProjectInstructionFilePaths(app, scope({ include: ['projects/a', 'projects/b'] }))
    expect(paths.filter((path) => path === 'projects/AGENTS.md')).toHaveLength(1)
    expect(paths.indexOf('projects/a/CLAUDE.md')).toBeLessThan(paths.indexOf('projects/b/AGENTS.md'))
  })

  it('skips an include shadowed by an exclude rule', () => {
    const app = createApp(['secrets/x.md'])
    expect(resolveProjectInstructionFilePaths(app, scope({ include: ['secrets'], exclude: ['secrets'] }))).toEqual(ROOT_FILES)
  })

  it('skips includes that do not exist in the vault', () => {
    expect(resolveProjectInstructionFilePaths(createApp([]), scope({ include: ['ghost/folder'] }))).toEqual(ROOT_FILES)
  })

  it('treats an empty/root exclude rule as blocking every include', () => {
    const app = createApp(['projects/web/x.md'])
    expect(resolveProjectInstructionFilePaths(app, scope({ include: ['projects/web'], exclude: ['/'] }))).toEqual(ROOT_FILES)
  })

  it('tolerates include entries with surrounding whitespace and slashes', () => {
    const app = createApp(['projects/web/x.md'])
    expect(resolveProjectInstructionFilePaths(app, scope({ include: ['  /projects/web/  '] }))).toContain('projects/web/CLAUDE.md')
  })
})

describe('resolveProjectInstructionTarget', () => {
  it('puts AGENTS.md in the first folder of the workspace', () => {
    const app = createApp(['novel/draft.md', 'other/x.md'])
    expect(resolveProjectInstructionTarget(app, scope({ include: ['novel', 'other'] }))).toBe('novel/AGENTS.md')
  })

  it('has no target when the workspace is the whole vault', () => {
    expect(resolveProjectInstructionTarget(createApp(['x.md']), scope({}))).toBeNull()
  })
})
