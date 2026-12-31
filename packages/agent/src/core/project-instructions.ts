import type { App } from '../platform/app.ts'
import { parentPath } from '../platform/app.ts'
import type { ProjectScope } from '../types/project.types.ts'

const PROJECT_INSTRUCTION_FILES = ['AGENTS.md', 'CLAUDE.md'] as const

const trimSlashes = (path: string): string => path.trim().replace(/^\/+|\/+$/g, '')

const isExcluded = (path: string, scope: ProjectScope): boolean =>
  scope.exclude.map(trimSlashes).some((rule) => rule === '' || path === rule || path.startsWith(`${rule}/`))

/** The folders from the vault down to `folder`, both included. The vault is `''`. */
const chainDownTo = (folder: string): string[] => (folder === '' ? [''] : [...chainDownTo(parentPath(folder)), folder])

/** The folder each entry of the workspace stands for: itself, or the one a file is in. */
function workspaceFolders(app: App, scope: ProjectScope): string[] {
  return scope.include
    .map(trimSlashes)
    .filter((path) => path !== '' && !isExcluded(path, scope))
    .flatMap((path) => {
      if (app.vault.getFolderByPath(path)) return [path]
      return app.vault.getFileByPath(path) ? [parentPath(path)] : []
    })
}

/**
 * Where a project's own AGENTS.md belongs: in the first folder of its
 * workspace. `null` when the workspace is the whole vault: an AGENTS.md at
 * its top is read by every project, and is not this project's.
 */
export function resolveProjectInstructionTarget(app: App, scope: ProjectScope): string | null {
  const folder = workspaceFolders(app, scope)[0]
  return folder ? `${folder}/${PROJECT_INSTRUCTION_FILES[0]}` : null
}

/** Every AGENTS.md / CLAUDE.md from the top of the vault down to the folders of the workspace, whether or not it exists. */
export function resolveProjectInstructionFilePaths(app: App, scope: ProjectScope): string[] {
  const folders = new Set(['', ...workspaceFolders(app, scope).flatMap(chainDownTo)])
  return [...folders].flatMap((folder) => PROJECT_INSTRUCTION_FILES.map((name) => (folder ? `${folder}/${name}` : name)))
}
