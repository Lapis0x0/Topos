import { type App, notice } from '../../platform/app.ts'

/**
 * Open a file a turn changed. The change itself is marked in the page that
 * shows the file, where it is kept or undone.
 */
export const openEditSummaryFile = (app: App, t: (keyPath: string, fallback?: string) => string, path: string): void => {
  if (path.startsWith('/') || path.startsWith('~')) {
    notice(t('chat.editSummary.outsideVault', 'This file is outside the vault.'))
    return
  }
  if (!app.vault.getFileByPath(path)) {
    notice(t('chat.editSummary.fileMissing', 'The file is gone or was moved.'))
    return
  }
  app.workspace.openFile(path)
}
