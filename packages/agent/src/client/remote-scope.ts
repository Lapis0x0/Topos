import { v4 as uuidv4 } from 'uuid'
import type { ClaudePluginChange } from '../core/cli-runtime/claude-plugins.ts'
import type { ChatRuntimeActions } from '../core/cli-runtime/actions.ts'
import type {
  CliConversationLease,
  CliModelCatalogSnapshot,
  CliRuntimeScope,
  CliSessionRecords,
  HermesProfile,
} from '../core/cli-runtime/conversation.ts'
import type { CliRuntimeConfiguration, CliRuntimeId, CliSessionRef } from '../core/cli-runtime/types.ts'
import type { ChatMessage } from '../types/chat.ts'
import type { AgentConnection } from './connection.ts'
import { RemoteConversation } from './remote-conversation.ts'

/**
 * The conversations one view holds: the one it shows with each CLI, and
 * those being opened. A conversation nobody holds is let go of; its run, if
 * it has one, goes on at the host.
 */
export class RemoteScope implements CliRuntimeScope {
  readonly sessionService: CliSessionRecords
  readonly chatRuntimeActions: ChatRuntimeActions
  private readonly selected = new Map<CliRuntimeId, { conversation: RemoteConversation; profileId?: string }>()
  private readonly holds = new Map<RemoteConversation, number>()
  private readonly stops: (() => void)[]

  constructor(private readonly connection: AgentConnection) {
    const { api } = connection
    this.sessionService = api
    this.chatRuntimeActions = {
      cancelRun: (ref) => api.cancelRun(ref),
      approveTool: ({ conversation, toolCallId, allowForConversation = false }) =>
        api.approve(conversation, toolCallId, allowForConversation),
      rejectTool: ({ conversation, toolCallId }) => api.reject(conversation, toolCallId),
      abortTool: async ({ conversation }) => {
        await api.cancelRun(conversation)
        return { kind: 'handled' }
      },
      answerQuestion: ({ conversation, toolCallId, payload }) => api.answer(conversation, toolCallId, payload),
      cancelQuestion: ({ conversation, toolCallId }) => api.answer(conversation, toolCallId, null),
      readSubagent: (ref) => api.readSubagent(ref),
      async watchSubagent(ref, listener) {
        const watch = uuidv4()
        const stop = connection.subscribe(`agent/subagent/${watch}`, (messages) => listener(messages as readonly ChatMessage[]))
        try {
          await api.watchSubagent(watch, ref)
        } catch (error) {
          stop()
          throw error
        }
        return stop
      },
    }
    this.stops = [
      connection.onReconnect(() => {
        for (const conversation of this.holds.keys()) void conversation.reattach().catch(() => undefined)
      }),
    ]
  }

  selectConversationRuntime(runtimeId: CliRuntimeId, profileId?: string): RemoteConversation {
    const selected = this.selected.get(runtimeId)
    return selected && selected.profileId === profileId ? selected.conversation : this.createConversationRuntime(runtimeId, profileId)
  }

  createConversationRuntime(runtimeId: CliRuntimeId, profileId?: string): RemoteConversation {
    const conversation = new RemoteConversation(this.link, { runtimeId, ...(profileId && { profileId }) })
    this.select(runtimeId, conversation, profileId)
    return conversation
  }

  selectConversationSession(ref: CliSessionRef): RemoteConversation {
    const conversation = this.find(ref) ?? new RemoteConversation(this.link, { ref })
    this.select(ref.runtimeId, conversation, ref.profileId)
    return conversation
  }

  openConversationSession(ref: CliSessionRef): CliConversationLease {
    const conversation = this.find(ref) ?? new RemoteConversation(this.link, { ref })
    this.hold(conversation)
    let held = true
    const release = () => {
      if (!held) return
      held = false
      this.letGo(conversation)
    }
    return {
      controller: conversation,
      commit: () => {
        if (!held) throw new Error('CLI conversation lease is no longer held.')
        this.select(ref.runtimeId, conversation, ref.profileId)
        release()
      },
      release,
    }
  }

  getDefaultConfiguration(runtimeId: CliRuntimeId): Promise<CliRuntimeConfiguration> {
    return this.connection.api.defaultConfiguration(runtimeId)
  }

  setSessionTitle(ref: CliSessionRef, title: string): Promise<void> {
    return this.connection.api.setSessionTitle(ref, title)
  }

  getModelCatalogSnapshot(): CliModelCatalogSnapshot {
    return this.connection.models.getSnapshot()
  }

  subscribeToModelCatalog(listener: () => void): () => void {
    return this.connection.models.subscribe(listener)
  }

  warmModelCatalog(runtimeId: CliRuntimeId): Promise<void> {
    return this.connection.api.warmModels(runtimeId)
  }

  warmConversationRuntime(runtimeId: CliRuntimeId): Promise<void> {
    return this.connection.api.warmRuntime(runtimeId)
  }

  getInstalledRuntimes = (): ReadonlySet<CliRuntimeId> | null => this.connection.installed.getSnapshot()

  subscribeToInstallations = (listener: () => void): (() => void) => this.connection.installed.subscribe(listener)

  claudePlugins() {
    return this.connection.api.claudePlugins()
  }

  changeClaudePlugin(change: ClaudePluginChange) {
    return this.connection.api.changeClaudePlugin(change)
  }

  listHermesProfiles(): Promise<readonly HermesProfile[]> {
    return this.connection.api.hermesProfiles()
  }

  dispose(): void {
    for (const stop of this.stops) stop()
    for (const conversation of this.holds.keys()) conversation.dispose()
    this.holds.clear()
    this.selected.clear()
  }

  private get link() {
    const { connection } = this
    return {
      api: connection.api,
      listen: (handle: string, listener: Parameters<typeof connection.onPatch>[1]) => connection.onPatch(handle, listener),
      models: (runtimeId: CliRuntimeId) => connection.models.getSnapshot().get(runtimeId) ?? [],
    }
  }

  private find(ref: CliSessionRef): RemoteConversation | undefined {
    return [...this.holds.keys()].find((conversation) => {
      const session = conversation.getSnapshot().sessionRef
      return session?.runtimeId === ref.runtimeId && session.nativeSessionId === ref.nativeSessionId
    })
  }

  private select(runtimeId: CliRuntimeId, conversation: RemoteConversation, profileId?: string): void {
    const previous = this.selected.get(runtimeId)?.conversation
    if (previous === conversation) return
    this.hold(conversation)
    this.selected.set(runtimeId, { conversation, ...(profileId && { profileId }) })
    if (previous) this.letGo(previous)
  }

  private hold(conversation: RemoteConversation): void {
    this.holds.set(conversation, (this.holds.get(conversation) ?? 0) + 1)
  }

  private letGo(conversation: RemoteConversation): void {
    const left = (this.holds.get(conversation) ?? 0) - 1
    if (left > 0) return void this.holds.set(conversation, left)
    this.holds.delete(conversation)
    conversation.dispose()
  }
}
