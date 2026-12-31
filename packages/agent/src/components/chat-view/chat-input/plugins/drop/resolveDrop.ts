import { type App, type TFile, type TFolder, isFile } from '../../../../../platform/app.ts'

import { type Mentionable } from '../../../../../types/mentionable.ts'

export type ResolvedDrop = {
  /** Vault resources — inserted as mention chips. */
  mentionables: Mentionable[]
  /** Files outside the vault — handed to the existing attachment classifier. */
  files: File[]
}

/**
 * Whether a drag carries something the chat input can take.
 *
 * Called during dragenter/dragover, where the browser blocks `getData()` and
 * `files` is always empty — only `types` is readable. So an inbound drag is
 * recognised from `types`, and the resolution below is deferred to the drop
 * itself.
 */
export function canAcceptDrop(app: App, dataTransfer: DataTransfer): boolean {
  const types = Array.from(dataTransfer.types ?? [])
  if (types.includes('Files')) {
    return true
  }
  return app.isDragged(dataTransfer)
}

/**
 * Normalises a drop into vault mentionables plus leftover external files.
 *
 * Both drag sources converge here: whatever an item's origin, it is classified
 * by what it actually is and where it lives. A dropped path inside the vault
 * becomes the same mention an internal drag would have produced.
 */
export function resolveDrop(app: App, dataTransfer: DataTransfer): ResolvedDrop {
  const mentionables: Mentionable[] = []
  const files: File[] = []
  const seenKeys = new Set<string>()

  const push = (mentionable: Mentionable, key: string) => {
    if (seenKeys.has(key)) return
    seenKeys.add(key)
    mentionables.push(mentionable)
  }

  const addVaultItem = (item: TFile | TFolder) => {
    if (isFile(item)) push({ type: 'file', file: item }, `file:${item.path}`)
    else push({ type: 'folder', folder: item }, `folder:${item.path}`)
  }

  for (const path of app.draggedPaths(dataTransfer)) {
    const item = app.vault.getFileByPath(path) ?? app.vault.getFolderByPath(path)
    if (item) addVaultItem(item)
  }

  for (const { file, isDirectory } of collectDroppedEntries(dataTransfer)) {
    const absolutePath = app.pathOfDropped(file)
    const inVault = absolutePath && app.vault.pathOf(absolutePath)
    const vaultItem = inVault ? (app.vault.getFileByPath(inVault) ?? app.vault.getFolderByPath(inVault)) : null

    if (vaultItem) {
      addVaultItem(vaultItem)
      continue
    }

    if (isDirectory) {
      // A directory has no content to attach. Outside the vault the absolute
      // path is the context itself — the agent reads it through its own tools.
      if (absolutePath) {
        push({ type: 'local-folder', path: absolutePath }, `local-folder:${absolutePath}`)
      }
      continue
    }

    files.push(file)
  }

  return { mentionables, files }
}

type DroppedEntry = {
  file: File
  isDirectory: boolean
}

/**
 * Pairs each dropped item with whether it is a directory.
 *
 * `webkitGetAsEntry` is the only trustworthy signal here: a dropped directory
 * still arrives as a `File`, and its `size` is the directory inode's size —
 * 352 bytes on macOS, not the zero that a "looks empty" heuristic assumes.
 * The entry must be read synchronously while the drop event is live.
 */
function collectDroppedEntries(dataTransfer: DataTransfer): DroppedEntry[] {
  const items = dataTransfer.items
  const entries: DroppedEntry[] = []

  for (let index = 0; index < (items?.length ?? 0); index += 1) {
    const item = items[index]
    if (item.kind !== 'file') {
      continue
    }
    const file = item.getAsFile()
    if (!file) {
      continue
    }
    entries.push({
      file,
      isDirectory: item.webkitGetAsEntry()?.isDirectory ?? false,
    })
  }

  if (entries.length > 0) {
    return entries
  }

  return Array.from(dataTransfer.files ?? []).map((file) => ({
    file,
    isDirectory: false,
  }))
}
