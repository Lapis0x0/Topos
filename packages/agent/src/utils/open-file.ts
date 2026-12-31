import type { App } from '../platform/app.ts'

/** Open a file of the vault in a new tab, at a line when one is given. */
export function openMarkdownFile(app: App, path: string, line?: number): void {
  if (!app.vault.getFileByPath(path)) return
  app.workspace.openFile(path, { newTab: true, ...(line !== undefined && { at: { line } }) })
}
