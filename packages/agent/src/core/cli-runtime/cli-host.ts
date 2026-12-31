import { fileAt, folderAt, type TFile, type TFolder } from '../../platform/app.ts'
import type { CliRuntimeId, CliSessionRef } from './types.ts'

/** One file as an agent found it and as it left it, checked against the disk. */
export type RecordedEdit = {
  sessionRef: CliSessionRef
  /** The tool message that made the change. */
  roundId: string
  /** Relative to the vault, or absolute outside it. */
  path: string
  /** `null`: the call created the file. */
  beforeContent: string | null
  afterContent: string
}

/** Small JSON files of the chat, by name, kept under `.topos`. */
export interface AgentFiles {
  read(name: string): Promise<unknown>
  write(name: string, value: unknown): Promise<void>
}

/** What the runtimes ask of the process they run in. */
export interface CliHost {
  /** The vault's folder, absolute. */
  vaultPath: string
  files: AgentFiles
  /** Where the user said a CLI is, on this machine. */
  getCliPath(runtimeId: CliRuntimeId): string | undefined
  recordEdit(edit: RecordedEdit): Promise<void>
}

/** Names a message mentions, turned back into files without looking at the disk: the message shows them even when they are gone. */
export const mentionResolver: { vault: { getFileByPath(path: string): TFile | null; getFolderByPath(path: string): TFolder | null } } = {
  vault: { getFileByPath: fileAt, getFolderByPath: folderAt },
}
