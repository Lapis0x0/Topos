import type { OwnToolKind } from './own-tools.ts'
import { fileAt, folderAt, type TFile, type TFolder } from '../../platform/app.ts'
import type { CliRuntime, CliRuntimeId } from './types.ts'

/** One file as an agent found it and as it left it, checked against the disk. */
export type RecordedEdit = {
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

/** One of the app's own tools, as a CLI offers it to its model. */
export interface CliTool {
  name: string
  description: string
  /** JSON Schema of an object. */
  input: Record<string, unknown>
  kind: OwnToolKind
}

export interface CliToolAnswer {
  text: string
  isError?: boolean
}

/** Where a CLI finds the tools as an MCP server. */
export interface ToolEndpoint {
  url: string
  headers: Record<string, string>
}

/** The app's own tools. */
export interface CliTools {
  list(): readonly CliTool[]
  call(name: string, input: unknown): Promise<CliToolAnswer>
  /** For a CLI that takes tools only from an MCP server. */
  serve(): Promise<ToolEndpoint>
}

/** What the runtimes ask of the process they run in. */
export interface CliHost {
  /** The vault's folder, absolute. */
  vaultPath: string
  files: AgentFiles
  /** Where the user said a CLI is, on this machine. */
  getCliPath(runtimeId: CliRuntimeId): string | undefined
  recordEdit(edit: RecordedEdit): Promise<void>
  tools: CliTools
  /** A runtime was made: what it runs from now on can be followed. */
  followRuntime?(runtime: CliRuntime): void
}

/** Names a message mentions, turned back into files without looking at the disk: the message shows them even when they are gone. */
export const mentionResolver: { vault: { getFileByPath(path: string): TFile | null; getFolderByPath(path: string): TFolder | null } } = {
  vault: { getFileByPath: fileAt, getFolderByPath: folderAt },
}
