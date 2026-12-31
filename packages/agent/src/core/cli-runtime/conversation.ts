import type { ClaudePluginChange, ClaudePluginCliResult, ClaudePluginList } from './claude-plugins.ts'
import type { ChatMessage, ChatUserMessage } from '../../types/chat.ts'
import type { ContentPart } from '../../types/llm/request.ts'

import type { ChatRuntimeActions } from './actions.ts'
import type {
  CliActiveRunState,
  CliCompactionBoundary,
  CliContextUsage,
  CliPermissionProfileUpdate,
  CliRewriteTurnInput,
  CliRuntimeConfiguration,
  CliRuntimeConfigurationUpdate,
  CliRuntimeId,
  CliRuntimeMcpServerStatus,
  CliRuntimeModel,
  CliRuntimeRunState,
  CliRuntimeSkill,
  CliSessionFallbackBoundary,
  CliSessionRef,
  CliTurnConfiguration,
  CliTurnInput,
} from './types.ts'

export type CliConversationSnapshot = Readonly<{
  /**
   * Stable identity for the selected conversation surface. Unlike
   * `sessionRef`, this exists before a provider-native session is bound and
   * must not change when that binding arrives.
   */
  surfaceId: string
  runtimeId: CliRuntimeId
  messages: readonly ChatMessage[]
  /** Ordered provider-native compaction events derived from the CLI session. */
  compactionBoundaries: readonly CliCompactionBoundary[]
  /**
   * Ordered "resumed session couldn't be reached, started a fresh one
   * instead" notices anchored into the transcript. See
   * `AcpCliRuntimeOptions.sessionRecovery`. Optional (unlike
   * `compactionBoundaries`) so existing snapshot fixtures that predate this
   * field stay valid; treat a missing value the same as an empty array.
   */
  sessionFallbackBoundaries?: readonly CliSessionFallbackBoundary[]
  sessionRef: CliSessionRef | null
  runState: CliRuntimeRunState
  /** True only while a provider-native context compaction is in flight. */
  isCompacting?: boolean
  error: string | null
  configuration?: CliRuntimeConfiguration | null
  turnConfigurationByUserMessageId?: Readonly<Record<string, CliTurnConfiguration>>
  /** Latest provider-reported context usage for the input ring; not persisted. */
  contextUsage?: CliContextUsage | null
  /** Bumped each time the runtime's skills change (`listSkills` answers
   * differently); not persisted. */
  skillsRevision?: number
}>

export type CliConversationTurn = Readonly<{
  userMessage: ChatUserMessage
  content: CliTurnInput['content']
  selectedSkills?: CliTurnInput['selectedSkills']
}>

export type CliConversationRewriteTurn = CliConversationTurn & Readonly<Pick<CliRewriteTurnInput, 'sourceUserMessageId'>>

export type CliStagedConversationTurn = Readonly<{
  surfaceId: string
  conversationEpoch: number
  userMessageId: string
}>

/**
 * One conversation as the chat drives it. The host runs it; the client's
 * copy follows the host's snapshot, and answers `stageTurn`,
 * `stageConfiguration` and `resetSession` at once, before the host has heard.
 */
export interface CliConversationController {
  getSnapshot(): CliConversationSnapshot
  subscribe(listener: () => void): () => void
  /** Settles once the first snapshot of the host is here. */
  readonly attached: Promise<void>
  /** Which conversation of the list this is, so that its run is found there. */
  bindConversation(conversationId: string): void
  resetSession(): void
  /** Read the session's history from the CLI. `null`: something else was opened meanwhile. */
  hydrateSession(ref: CliSessionRef): Promise<CliHydratedSession | null>
  ensureReady(initialConfiguration?: CliRuntimeConfigurationUpdate): Promise<void>
  stageTurn(userMessage: ChatUserMessage): CliStagedConversationTurn
  rejectStagedTurn(stagedTurn: CliStagedConversationTurn, error: unknown): void
  sendTurn(turn: CliConversationTurn): Promise<void>
  rewriteTurn(turn: CliConversationRewriteTurn): Promise<void>
  cancel(): Promise<void>
  compact(): Promise<void>
  stageConfiguration(update?: CliRuntimeConfigurationUpdate): CliRuntimeConfiguration | undefined
  updateConfiguration(update: CliRuntimeConfigurationUpdate): Promise<CliRuntimeConfiguration | undefined>
  updatePermissionProfile(update: CliPermissionProfileUpdate): Promise<void>
  listSkills(): Promise<readonly CliRuntimeSkill[]>
  /** Load what the plugin manager changed. Claude Code only; the others have nothing to load. */
  reloadPlugins(): Promise<void>
  mcpServerStatus(): Promise<readonly CliRuntimeMcpServerStatus[]>
  toggleMcpServer(name: string, enabled: boolean): Promise<void>
  reconnectMcpServer(name: string): Promise<void>
}

export type CliHydratedSession = Readonly<{
  ref: CliSessionRef
}>

/** An opened conversation, held until it is committed or released. Releasing after a commit does nothing. */
export type CliConversationLease = {
  readonly controller: CliConversationController
  commit(): void
  release(): void
}

export type CliModelCatalogSnapshot = ReadonlyMap<CliRuntimeId, readonly CliRuntimeModel[]>

export type HermesProfile = Readonly<{
  id: string
  displayName: string
  /** Model configured in the profile's `config.yaml`, when it declares one. */
  model?: string
}>

/** A conversation whose CLI is at work, whether or not a window shows it. */
export type CliConversationRunSummary = Readonly<{
  conversationId: string
  runtimeId: CliRuntimeId
  runState: CliActiveRunState
}>

/** What the chat remembers about sessions besides what the CLIs keep. */
export interface CliSessionRecords {
  getRememberedConfiguration(ref: CliSessionRef): Promise<{ modelId?: string | null; reasoningEffort?: string | null }>
  rememberConfiguration(ref: CliSessionRef, configuration: { modelId?: string | null; reasoningEffort?: string | null }): Promise<void>
  recordOpenedSession(ref: CliSessionRef): Promise<void>
  recordUserDisplay(
    ref: CliSessionRef,
    transportContent: string | ContentPart[],
    message: ChatUserMessage,
    configuration?: CliTurnConfiguration,
  ): Promise<void>
  rebindOverlay(previous: CliSessionRef, next: CliSessionRef, droppedUserMessageIds?: readonly string[]): Promise<void>
}

/** One chat view's hold on the conversations it shows. */
export interface CliRuntimeScope {
  readonly sessionService: CliSessionRecords
  readonly chatRuntimeActions: ChatRuntimeActions
  selectConversationRuntime(runtimeId: CliRuntimeId, profileId?: string): CliConversationController
  createConversationRuntime(runtimeId: CliRuntimeId, profileId?: string): CliConversationController
  selectConversationSession(ref: CliSessionRef): CliConversationController
  openConversationSession(ref: CliSessionRef): CliConversationLease
  /** What the CLI runs on when nothing was chosen. */
  getDefaultConfiguration(runtimeId: CliRuntimeId): Promise<CliRuntimeConfiguration>
  setSessionTitle(ref: CliSessionRef, title: string): Promise<void>
  getModelCatalogSnapshot(): CliModelCatalogSnapshot
  subscribeToModelCatalog(listener: () => void): () => void
  warmModelCatalog(runtimeId: CliRuntimeId): Promise<void>
  warmConversationRuntime(runtimeId: CliRuntimeId): Promise<void>
  /** The CLIs found on the host's machine; `null` until they were looked for. */
  getInstalledRuntimes(): ReadonlySet<CliRuntimeId> | null
  subscribeToInstallations(listener: () => void): () => void
  listHermesProfiles(): Promise<readonly HermesProfile[]>
  claudePlugins(): Promise<ClaudePluginCliResult<ClaudePluginList>>
  changeClaudePlugin(change: ClaudePluginChange): Promise<ClaudePluginCliResult<string>>
  dispose(): void
}
