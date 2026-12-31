import { v4 as uuidv4 } from 'uuid'
import type {
  CliConversationController,
  CliConversationRewriteTurn,
  CliConversationSnapshot,
  CliConversationTurn,
  CliHydratedSession,
  CliStagedConversationTurn,
} from '../core/cli-runtime/conversation.ts'
import type {
  CliPermissionProfileUpdate,
  CliRuntimeConfiguration,
  CliRuntimeConfigurationUpdate,
  CliRuntimeId,
  CliRuntimeModel,
  CliSessionRef,
} from '../core/cli-runtime/types.ts'
import type { AgentRemoteApi, ConversationCalls, ConversationTarget } from '../shared/remote.ts'
import { applySnapshotPatch, type SnapshotPatch } from '../shared/snapshot-patch.ts'
import type { ChatUserMessage } from '../types/chat.ts'

/** What a conversation asks of the connection. */
export interface ConversationLink {
  api: AgentRemoteApi
  listen(handle: string, listener: (patch: SnapshotPatch) => void): () => void
  models(runtimeId: CliRuntimeId): readonly CliRuntimeModel[]
}

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error))

const surfaceIdOf = (runtimeId: CliRuntimeId): string => `cli:${runtimeId}:${uuidv4()}`

/**
 * A conversation of the host, as one view holds it. What the person does
 * shows at once; the host's snapshot follows and is what counts.
 */
export class RemoteConversation implements CliConversationController {
  private readonly handle = uuidv4()
  private snapshot: CliConversationSnapshot
  private readonly listeners = new Set<() => void>()
  private stopListening: () => void
  /** Sent, and not yet in a snapshot of the host. */
  private stagedMessage: ChatUserMessage | null = null
  private epoch = 0
  private disposed = false
  private conversationId: string | null = null
  attached: Promise<void>

  constructor(
    private readonly link: ConversationLink,
    private readonly target: { runtimeId: CliRuntimeId; profileId?: string } | { ref: CliSessionRef },
  ) {
    const runtimeId = 'ref' in target ? target.ref.runtimeId : target.runtimeId
    const surfaceId = surfaceIdOf(runtimeId)
    this.snapshot = {
      surfaceId,
      runtimeId,
      messages: [],
      compactionBoundaries: [],
      sessionFallbackBoundaries: [],
      turnConfigurationByUserMessageId: {},
      sessionRef: null,
      runState: 'idle',
      isCompacting: false,
      error: null,
      configuration: null,
      contextUsage: null,
    }
    this.stopListening = link.listen(this.handle, this.receive)
    this.attached = this.open('ref' in target ? target : { ...target, surfaceId })
  }

  getSnapshot = (): CliConversationSnapshot => this.snapshot

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  bindConversation(conversationId: string): void {
    if (this.conversationId === conversationId) return
    this.conversationId = conversationId
    this.tell('bindConversation', conversationId)
  }

  resetSession(): void {
    const { runtimeId, configuration } = this.snapshot
    const surfaceId = surfaceIdOf(runtimeId)
    this.epoch++
    this.stagedMessage = null
    this.publish({
      surfaceId,
      runtimeId,
      messages: [],
      compactionBoundaries: [],
      sessionFallbackBoundaries: [],
      turnConfigurationByUserMessageId: {},
      sessionRef: null,
      runState: 'idle',
      error: null,
      configuration,
      contextUsage: null,
    })
    this.tell('resetSession', surfaceId)
  }

  async hydrateSession(ref: CliSessionRef): Promise<CliHydratedSession | null> {
    this.epoch++
    const bound = await this.call('hydrateSession', ref)
    return bound && { ref: bound }
  }

  async ensureReady(configuration?: CliRuntimeConfigurationUpdate): Promise<void> {
    await this.call('ensureReady', configuration)
  }

  stageTurn(userMessage: ChatUserMessage): CliStagedConversationTurn {
    const { snapshot } = this
    this.stagedMessage = userMessage
    this.publish({ ...snapshot, messages: [...snapshot.messages, userMessage], runState: 'running', error: null })
    this.tell('stageTurn', userMessage)
    return { surfaceId: snapshot.surfaceId, conversationEpoch: this.epoch, userMessageId: userMessage.id }
  }

  rejectStagedTurn(turn: CliStagedConversationTurn, error: unknown): void {
    if (turn.conversationEpoch !== this.epoch) return
    this.tell('rejectStagedTurn', turn.userMessageId, messageOf(error))
  }

  async sendTurn(turn: CliConversationTurn): Promise<void> {
    await this.call('sendTurn', turn)
  }

  async rewriteTurn(turn: CliConversationRewriteTurn): Promise<void> {
    await this.call('rewriteTurn', turn)
  }

  async cancel(): Promise<void> {
    await this.call('cancel')
  }

  async compact(): Promise<void> {
    await this.call('compact')
  }

  stageConfiguration(update: CliRuntimeConfigurationUpdate = {}): CliRuntimeConfiguration | undefined {
    const { snapshot } = this
    // a session that runs has its configuration from the CLI
    if (snapshot.sessionRef && snapshot.configuration) return snapshot.configuration
    const configuration = stagedConfiguration(this.link.models(snapshot.runtimeId), snapshot.configuration, update)
    if (!configuration) return undefined
    this.publish({ ...snapshot, configuration, error: null })
    this.tell('stageConfiguration', update)
    return configuration
  }

  async updateConfiguration(update: CliRuntimeConfigurationUpdate): Promise<CliRuntimeConfiguration | undefined> {
    return (await this.call('updateConfiguration', update)) ?? undefined
  }

  async updatePermissionProfile(update: CliPermissionProfileUpdate): Promise<void> {
    await this.call('updatePermissionProfile', update)
  }

  async listSkills() {
    return this.call('listSkills')
  }

  async reloadPlugins(): Promise<void> {
    await this.call('reloadPlugins')
  }

  async mcpServerStatus() {
    return this.call('mcpServerStatus')
  }

  async toggleMcpServer(name: string, enabled: boolean): Promise<void> {
    await this.call('toggleMcpServer', name, enabled)
  }

  async reconnectMcpServer(name: string): Promise<void> {
    await this.call('reconnectMcpServer', name)
  }

  /** The connection is back: ask where the conversation got to, or open it again. */
  async reattach(): Promise<void> {
    if (this.disposed) return
    const current = await this.link.api.current(this.handle)
    if (this.disposed) return
    if (current) return this.accept(current)
    const { sessionRef, surfaceId } = this.snapshot
    const target = 'ref' in this.target ? null : this.target
    this.attached = this.open(
      sessionRef ? { ref: sessionRef } : target ? { ...target, surfaceId } : (this.target as { ref: CliSessionRef }),
    )
    await this.attached
    if (sessionRef && !this.snapshot.sessionRef) await this.hydrateSession(sessionRef)
    if (this.conversationId) this.tell('bindConversation', this.conversationId)
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.stopListening()
    this.listeners.clear()
    void this.link.api.close(this.handle).catch(() => undefined)
  }

  private async open(target: ConversationTarget): Promise<void> {
    this.accept(await this.link.api.open(this.handle, target))
  }

  /** The host's whole snapshot, plus what it cannot know of yet. */
  private accept(snapshot: CliConversationSnapshot): void {
    const configuration = snapshot.configuration ?? this.snapshot.configuration
    this.publish(this.withStaged({ ...snapshot, configuration }))
  }

  private receive = (patch: SnapshotPatch): void => {
    this.publish(this.withStaged(applySnapshotPatch(this.snapshot, patch)))
  }

  private withStaged(snapshot: CliConversationSnapshot): CliConversationSnapshot {
    const staged = this.stagedMessage
    if (!staged || snapshot.messages.some((message) => message.id === staged.id)) return snapshot
    return { ...snapshot, messages: [...snapshot.messages, staged], runState: 'running' }
  }

  private publish(snapshot: CliConversationSnapshot): void {
    if (this.disposed) return
    this.snapshot = snapshot
    for (const listener of [...this.listeners]) listener()
  }

  private async call<K extends keyof ConversationCalls>(
    method: K,
    ...args: Parameters<ConversationCalls[K]>
  ): Promise<ReturnType<ConversationCalls[K]>> {
    const result = await this.link.api.call(this.handle, method, args)
    if (method === 'stageTurn') this.stagedMessage = null
    return result as ReturnType<ConversationCalls[K]>
  }

  /** A call nobody waits for. Whether it arrived shows in the snapshot. */
  private tell<K extends keyof ConversationCalls>(method: K, ...args: Parameters<ConversationCalls[K]>): void {
    void this.call(method, ...args).catch((error: unknown) => {
      if (!this.disposed) console.warn(`agent: ${method} failed`, error)
    })
  }
}

/** The configuration as it will be, chosen among the models known. The host decides the same when it hears of it. */
function stagedConfiguration(
  known: readonly CliRuntimeModel[],
  current: CliRuntimeConfiguration | null | undefined,
  update: CliRuntimeConfigurationUpdate,
): CliRuntimeConfiguration | undefined {
  const models = [...known]
  if (models.length === 0) return undefined
  const wanted = 'modelId' in update ? update.modelId : current?.modelId
  const model = models.find(({ id }) => id === wanted)
  const modelId = model?.id ?? null
  const effort = 'reasoningEffort' in update ? update.reasoningEffort : current?.modelId === modelId ? current.reasoningEffort : null
  return { models, modelId, reasoningEffort: model?.reasoningEfforts.some(({ id }) => id === effort) ? (effort ?? null) : null }
}
