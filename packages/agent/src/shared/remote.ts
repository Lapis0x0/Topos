import type {} from '@topos/core/shared'
import type { ChatRuntimeActionResult } from '../core/cli-runtime/actions.ts'
import type { ClaudePluginChange, ClaudePluginCliResult, ClaudePluginList } from '../core/cli-runtime/claude-plugins.ts'
import type {
  CliConversationRewriteTurn,
  CliConversationRunSummary,
  CliConversationSnapshot,
  CliConversationTurn,
  CliSessionRecords,
  HermesProfile,
} from '../core/cli-runtime/conversation.ts'
import type { OwnTool } from '../core/cli-runtime/own-tools.ts'
import type {
  CliPermissionProfileUpdate,
  CliRuntimeConfiguration,
  CliRuntimeConfigurationUpdate,
  CliRuntimeId,
  CliRuntimeMcpServerStatus,
  CliRuntimeModel,
  CliRuntimeSkill,
  CliSessionRef,
  CliSubagentRef,
} from '../core/cli-runtime/types.ts'
import type { ConversationEntry, ConversationPatch } from '../core/conversations/types.ts'
import type { McpServer, McpServerState } from '../core/mcp/servers.ts'
import type { WebSearchSettings } from '../core/web-search/types.ts'
import type { ChatMessage, ChatUserMessage } from '../types/chat.ts'
import type { SnapshotPatch } from './snapshot-patch.ts'

/** Which conversation a view opens: a new one, or a session the CLI keeps. */
export type ConversationTarget = { runtimeId: CliRuntimeId; profileId?: string; surfaceId: string } | { ref: CliSessionRef }

/** What a view does with the conversation it holds. */
export interface ConversationCalls {
  bindConversation(conversationId: string): void
  resetSession(surfaceId: string): void
  hydrateSession(ref: CliSessionRef): CliSessionRef | null
  ensureReady(configuration?: CliRuntimeConfigurationUpdate): void
  stageTurn(userMessage: ChatUserMessage): void
  rejectStagedTurn(userMessageId: string, error: string): void
  sendTurn(turn: CliConversationTurn): void
  rewriteTurn(turn: CliConversationRewriteTurn): void
  cancel(): void
  compact(): void
  stageConfiguration(update: CliRuntimeConfigurationUpdate): void
  updateConfiguration(update: CliRuntimeConfigurationUpdate): CliRuntimeConfiguration | null
  updatePermissionProfile(update: CliPermissionProfileUpdate): void
  listSkills(): readonly CliRuntimeSkill[]
  reloadPlugins(): void
  mcpServerStatus(): readonly CliRuntimeMcpServerStatus[]
  toggleMcpServer(name: string, enabled: boolean): void
  reconnectMcpServer(name: string): void
}

/** Whether a CLI is on the machine the host runs on. */
export interface CliInstallation {
  runtimeId: CliRuntimeId
  /** The program found, `null` when there is none. */
  path: string | null
  /** Where the person said it is. */
  override: string | null
  /** There is nothing to run there. */
  overrideMissing: boolean
}

type Async<T> = { [K in keyof T]: T[K] extends (...args: infer A) => infer R ? (...args: A) => Promise<Awaited<R>> : never }

/**
 * The chat's host side, `ctx.rpc.expose('agent', …)`. A view opens each
 * conversation under a handle of its own making, and listens to
 * `agent/conversation/<handle>`; the handle ends when the view closes it or
 * nobody listens any more. The conversation itself lives on while its CLI works.
 */
export interface AgentRemoteApi {
  open(handle: string, target: ConversationTarget): Promise<CliConversationSnapshot>
  /** The conversation as it is, after the connection was lost; `null` once the handle ended. */
  current(handle: string): Promise<CliConversationSnapshot | null>
  close(handle: string): Promise<void>
  /** `method` is one of `ConversationCalls`. */
  call(handle: string, method: keyof ConversationCalls, args: unknown[]): Promise<unknown>

  approve(ref: CliSessionRef, toolCallId: string, forConversation: boolean): Promise<ChatRuntimeActionResult>
  reject(ref: CliSessionRef, toolCallId: string): Promise<ChatRuntimeActionResult>
  /** `payload: null` puts the question away and stops the run. */
  answer(ref: CliSessionRef, toolCallId: string, payload: unknown): Promise<ChatRuntimeActionResult>
  cancelRun(ref: CliSessionRef): Promise<void>
  readSubagent(ref: CliSubagentRef): Promise<readonly ChatMessage[]>
  /** Sends the transcript on `agent/subagent/<watch>` until nobody listens. */
  watchSubagent(watch: string, ref: CliSubagentRef): Promise<void>

  getRememberedConfiguration: Async<CliSessionRecords>['getRememberedConfiguration']
  rememberConfiguration: Async<CliSessionRecords>['rememberConfiguration']
  recordOpenedSession: Async<CliSessionRecords>['recordOpenedSession']
  recordUserDisplay: Async<CliSessionRecords>['recordUserDisplay']
  rebindOverlay: Async<CliSessionRecords>['rebindOverlay']

  models(): Promise<[CliRuntimeId, readonly CliRuntimeModel[]][]>
  warmModels(runtimeId: CliRuntimeId): Promise<void>
  warmRuntime(runtimeId: CliRuntimeId): Promise<void>
  defaultConfiguration(runtimeId: CliRuntimeId): Promise<CliRuntimeConfiguration>
  setSessionTitle(ref: CliSessionRef, title: string): Promise<void>
  hermesProfiles(): Promise<readonly HermesProfile[]>
  runs(): Promise<CliConversationRunSummary[]>

  /** The app's own tools, which the CLIs call. */
  tools(): Promise<OwnTool[]>

  /** The skills of the vault, for the agent that comes with Topos. */
  skills(): Promise<CliRuntimeSkill[]>
  /** Its MCP servers and web search, with `KEPT_SECRET` in place of every secret. */
  mcpServers(): Promise<McpServerState[]>
  /** `previous` is the name of the server it replaces, `null` for a new one. */
  saveMcpServer(previous: string | null, server: McpServer): Promise<void>
  removeMcpServer(name: string): Promise<void>
  toggleMcpServer(name: string, enabled: boolean): Promise<void>
  reconnectMcpServer(name: string): Promise<void>
  webSearch(): Promise<WebSearchSettings>
  saveWebSearch(settings: WebSearchSettings): Promise<WebSearchSettings>

  claudePlugins(): Promise<ClaudePluginCliResult<ClaudePluginList>>
  changeClaudePlugin(change: ClaudePluginChange): Promise<ClaudePluginCliResult<string>>

  /** `again` looks at the machine anew. */
  installations(again?: boolean): Promise<CliInstallation[]>
  /** An empty path looks for the program again. */
  setCliPath(runtimeId: CliRuntimeId, path: string): Promise<CliInstallation[]>

  /** The vault's folder, as the CLIs write its paths. */
  vault(): Promise<{ name: string; path: string }>

  conversations(): Promise<ConversationEntry[]>
  putConversation(entry: ConversationEntry): Promise<void>
  /** `null` takes a field away. `false`: there is no such conversation. */
  patchConversations(patches: { id: string; patch: ConversationPatch }[]): Promise<void>
  removeConversations(ids: string[]): Promise<void>

  /**
   * Have the `title` model name the conversation after `input`, what was first
   * said in it. Nothing happens without a model, when it fails, or when the
   * title is no longer `expected`: the person named it.
   */
  generateTitle(conversationId: string, request: { input: string; prompt: string; expected: string }): Promise<void>
  /** Writes the conversation to a note, and gives its path. */
  exportConversation(conversationId: string, options: ExportOptions): Promise<string>
}

export interface ExportOptions {
  includeThinking: boolean
  includeToolCalls: boolean
}

/** A conversation began to wait for the person, or its work came to an end. */
export interface AgentNotice {
  conversationId: string
  kind: 'approval' | 'completed' | 'error'
  /** The same for the same happening, wherever it is heard. */
  key: string
}

/** What the host tells clients, by topic. */
export interface AgentEvents {
  [topic: `agent/conversation/${string}`]: SnapshotPatch
  [topic: `agent/subagent/${string}`]: readonly ChatMessage[]
  'agent/models': [CliRuntimeId, readonly CliRuntimeModel[]][]
  'agent/runs': CliConversationRunSummary[]
  'agent/mcp': McpServerState[]
  'agent/conversations': ConversationEntry[]
  'agent/notice': AgentNotice
}

declare module '@topos/core/shared' {
  interface RemoteServices {
    agent: AgentRemoteApi
  }
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type -- merged into the interface core declares
  interface RemoteEvents extends AgentEvents {}
}
