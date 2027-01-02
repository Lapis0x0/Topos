import type { Context } from '@topos/cordis'
import { Observable } from '@topos/core/client'
import { v4 as uuidv4 } from 'uuid'
import { plainTextToEditorState } from '../components/chat-view/chat-input/utils/plain-text-to-editor-state.ts'
import { mentionableNames } from '../components/chat-view/chat-input/useMentionableName.ts'
import {
  getCliChatOperationCoordinator,
  isCliConversationActive,
  registerCliConversationProfileId,
} from '../components/chat-view/cliChatIntegration.ts'
import { rewriteMessage, submitMessage } from '../components/chat-view/submit-message.ts'
import { newInputMessage } from '../components/chat-view/useChatInput.ts'
import { aboutSelection } from '../components/chat-view/useComposedDrafts.ts'
import { DEFAULT_ASSISTANT_ID } from '../core/assistants/types.ts'
import type { CliConversationController, CliConversationSnapshot } from '../core/cli-runtime/conversation.ts'
import type { CliRuntimeSkill, CliTurnConfiguration } from '../core/cli-runtime/types.ts'
import type { ChatUserMessage } from '../types/chat.ts'
import type { App } from '../platform/app.ts'
import { Modals } from '../platform/modals.ts'
import type { ComposeDraft } from '../shared/compose.ts'
import { openChat } from './open-chat.ts'
import { RemoteScope } from './remote-scope.ts'
import { AGENT_CONFIG, readSettings } from './settings.ts'
import { translate } from './words.ts'

/** As the chat window names them: `ask` changes nothing, `agent` asks before it does, `agent-yolo` approves everything. */
export type AgentMode = 'ask' | 'agent' | 'agent-yolo'

/** What is asked in an embedded conversation. */
export interface EmbeddedMessage {
  text: string
  /** Whatever mode the chat window is in. */
  mode: AgentMode
  /** Counts with the first message only; the default one without it. */
  assistantId?: string
  /** `<provider>/<model>`; the assistant's own without it. */
  modelId?: string
  selection?: ComposeDraft['selection']
  /** Told to the model with this message, and not shown. */
  context?: string
}

/**
 * A new conversation with Topos's own agent, outside the chat window. It is
 * in the list of conversations from its first message on.
 * `ConversationTimeline` shows it, and `ConversationComposer` is its input box.
 */
export interface EmbeddedConversation {
  /** `running` from the call of `send` until the answer is over, also while it waits for the person. */
  readonly state: Observable<{ hasMessages: boolean; running: boolean }>
  /**
   * Settles once the agent has taken the message, or it was stopped before
   * that. Rejects, with what to tell the person, when it cannot be sent. What
   * goes wrong in answering shows in the timeline.
   */
  send(message: EmbeddedMessage): Promise<void>
  stop(): void
  /** Go on in the chat window; an answer under way is not cut off. */
  openInChat(): void
  /** Its owner is gone: an answer under way stops, unless it went on in the chat window. */
  dispose(): void
}

const RUNTIME = 'topos'

export const profileOf = (mode: AgentMode) => ({ mode: mode === 'ask' ? mode : 'agent', yoloEnabled: mode === 'agent-yolo' }) as const

/** How a message is sent, besides what it says. */
export type SendOptions = Omit<EmbeddedMessage, 'text' | 'selection'>

/** What `ctx.agent.embed()` gives, with what the components of this package need of it. */
export class EmbeddedChat implements EmbeddedConversation {
  readonly state = new Observable({ hasMessages: false, running: false })
  /** `null` until there is something to open at the host. */
  readonly snapshot = new Observable<CliConversationSnapshot | null>(null)
  /** How hard the model thinks; `null` leaves it to the model. */
  readonly effort = new Observable<string | null>(null)
  readonly scope: RemoteScope
  private readonly app: App
  private readonly id = uuidv4()
  private controller?: CliConversationController
  private profileId?: string
  /** How the last message was sent; one that is changed is sent the same way. */
  private last: SendOptions = { mode: 'ask' }
  /** A message on its way to the agent. */
  private submission: Promise<unknown> | null = null
  private stops = 0
  private inChat = false
  private disposed = false

  constructor(private readonly ctx: Context) {
    const { connection } = ctx.agent
    connection.start()
    this.app = ctx.agent.createApp(new Modals())
    this.scope = new RemoteScope(connection)
  }

  async send({ text, selection, ...options }: EmbeddedMessage): Promise<void> {
    const message = { ...newInputMessage(), content: plainTextToEditorState(text) }
    await this.submit(selection ? aboutSelection(message, selection, this.nameOf()) : message, options)
  }

  /** Whether the agent has taken `message`; it has not when it was stopped before. Otherwise as `send`. */
  async submit(message: ChatUserMessage, options: SendOptions): Promise<boolean> {
    if (this.disposed) return false
    if (this.state.getSnapshot().running) throw new Error(translate(this.ctx)('chat.embedded.busy'))
    return this.track(this.deliver(message, options))
  }

  /** Send a message again as it was changed: what came after it goes. */
  rewrite = async (source: ChatUserMessage, edited: ChatUserMessage, configuration?: CliTurnConfiguration): Promise<void> => {
    if (this.disposed || !this.controller || this.state.getSnapshot().running) return
    const { connection } = this.ctx.agent
    await rewriteMessage(source, edited, configuration, {
      ...this.common(this.controller, this.last),
      touchConversation: (id, session) => connection.touchConversation(id, session),
    })
  }

  /** How a passage is named in the text of a message, where the person has passages shown there. */
  nameOf() {
    const inText = (readSettings(this.ctx).chatOptions.mentionDisplayMode ?? 'inline') === 'inline'
    return inText ? mentionableNames(translate(this.ctx)).nameOf : null
  }

  /** What the assistant knows to do, before anything was asked too. */
  async skills(assistantId?: string): Promise<readonly CliRuntimeSkill[]> {
    const controller = this.conversationWith(assistantId)
    await controller.ensureReady()
    return controller.listSkills()
  }

  /** The person chose another mode: what is under way goes on in it. */
  setMode(mode: AgentMode): void {
    if (!this.controller || !this.state.getSnapshot().hasMessages) return
    this.last = { ...this.last, mode }
    this.keepMode(mode)
    void this.controller.updatePermissionProfile(profileOf(mode)).catch(this.warn)
  }

  stop(): void {
    void this.cancel().catch(this.warn)
  }

  openInChat(): void {
    this.inChat = true
    // the list has it once the agent took the message
    const ready = (this.submission ?? Promise.resolve()).catch(() => {})
    void ready.then(() => this.ctx.fiber.isRunning && openChat(this.ctx, this.ctx.agent.connection.conversation(this.id)?.id))
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    const over = this.inChat ? Promise.resolve(this.submission) : this.cancel()
    void over.catch(this.warn).finally(() => this.scope.dispose())
  }

  private readonly warn = (error: unknown) => this.ctx.logger('agent').warn(error)

  private async track<T>(submission: Promise<T>): Promise<T> {
    this.submission = submission
    this.update()
    try {
      return await submission
    } finally {
      if (this.submission === submission) this.submission = null
      this.update()
    }
  }

  private async deliver(message: ChatUserMessage, options: SendOptions): Promise<boolean> {
    const { ctx } = this
    const { connection } = ctx.agent
    const { stops } = this
    const controller = this.conversationWith(options.assistantId)
    await ctx.config.ready(AGENT_CONFIG)
    await controller.updateConfiguration({ modelId: options.modelId ?? null, reasoningEffort: this.effort.getSnapshot() })
    if (this.stops !== stops) return false
    this.last = options
    this.keepMode(options.mode)
    let accepted = false
    await submitMessage(message, {
      ...this.common(controller, options),
      conversations: {
        getConversation: (id) => connection.conversation(id),
        createOrTouchCliConversation: (id, session) => connection.touchConversation(id, session),
        updateConversationTitle: (id, title) => connection.patchConversations([{ id, patch: { title } }]),
        nameConversation: connection.api.generateTitle,
      },
      language: ctx.i18n.locale.getSnapshot(),
      onAccepted: () => void (accepted = true),
    })
    return accepted
  }

  private common(controller: CliConversationController, { mode, context }: SendOptions) {
    return {
      app: this.app,
      runtimeId: RUNTIME,
      profileId: this.profileId,
      controller,
      coordinator: getCliChatOperationCoordinator(controller),
      scope: this.scope,
      settings: readSettings(this.ctx),
      permissionProfile: profileOf(mode),
      conversationId: this.id,
      activeFile: this.app.workspace.getActiveFile(),
      context,
    } as const
  }

  /** The chat window finds the conversation in this mode; its next ones start as they would have. */
  private keepMode(mode: AgentMode): void {
    const profile = profileOf(mode)
    this.ctx.agent.connection.preferences.keepCliMode(this.id, RUNTIME, profile.mode, profile.yoloEnabled)
  }

  /** The conversation at the host. It belongs to one assistant: until the first message another one means another conversation. */
  private conversationWith(assistantId?: string): CliConversationController {
    const profileId = assistantId === DEFAULT_ASSISTANT_ID ? undefined : assistantId
    const begun = this.snapshot.getSnapshot()?.messages.length
    if (this.controller && (begun || profileId === this.profileId)) return this.controller
    this.profileId = profileId
    const controller = this.scope.createConversationRuntime(RUNTIME, profileId)
    this.controller = controller
    if (profileId) registerCliConversationProfileId(controller, profileId)
    controller.bindConversation(this.id)
    const follow = () => {
      if (this.controller !== controller) return
      this.snapshot.set(controller.getSnapshot())
      this.update()
    }
    controller.subscribe(follow)
    getCliChatOperationCoordinator(controller).subscribe(() => this.update())
    follow()
    return controller
  }

  private async cancel(): Promise<void> {
    this.stops++
    if (!this.controller || !this.state.getSnapshot().running) return
    await getCliChatOperationCoordinator(this.controller).cancelCurrentOperation(this.controller)
  }

  private update(): void {
    const snapshot = this.snapshot.getSnapshot()
    const operation = this.controller && getCliChatOperationCoordinator(this.controller).getSnapshot()
    // once the agent has the message only its own work counts
    const sending = this.submission !== null && operation?.submissionPhase !== 'accepted'
    const running = sending || operation?.isTransitioning === true || isCliConversationActive(snapshot)
    const hasMessages = (snapshot?.messages.length ?? 0) > 0
    const before = this.state.getSnapshot()
    if (before.running !== running || before.hasMessages !== hasMessages) this.state.set({ hasMessages, running })
  }
}
