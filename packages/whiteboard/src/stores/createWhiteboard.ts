// Shared "create a new whiteboard" flow behind the creation entries
// (command + ribbon + folder context menu). The command and ribbon pass the
// folder from the module settings ("New whiteboard folder"; Obsidian's
// default location for new notes when unset, see ./settings.ts); the folder
// menu action passes the right-clicked folder.
// All funnel through this one function so naming, conflict resolution,
// and open-after-create behavior can never drift between the entry
// points (src/index.tsx wires all of them to this).

import type { BoardHost } from '../platform/types.ts'
import { emptyBoard, serializeBoard } from '../domain/fileFormat.ts'
import { generateBoardFileName } from '../domain/naming.ts'

export async function createWhiteboard(host: BoardHost, folderPath: string): Promise<void> {
  const { t } = host
  try {
    const baseName = t('file.newWhiteboardBaseName')
    const existingNames = new Set(
      host.vault
        .listChildren(folderPath)
        .filter((entry) => entry.kind === 'file')
        .map((entry) => entry.name),
    )
    const fileName = generateBoardFileName(baseName, existingNames)
    const path = folderPath ? `${folderPath}/${fileName}` : fileName

    await host.vault.ensureFolder(folderPath)
    await host.vault.createText(path, serializeBoard(emptyBoard()))
    await host.ui.openFileAt({ path })
  } catch (error) {
    console.error('[whiteboard] failed to create a new whiteboard', error)
    host.ui.notice(t('error.createFailed'))
  }
}
