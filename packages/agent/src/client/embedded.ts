import type { Context } from '@topos/cordis'
import { Observable } from '@topos/core/client'
import { v4 as uuidv4 } from 'uuid'
import { mentionableNames } from '../components/chat-view/chat-input/useMentionableName.ts'
import {
  getCliChatOperationCoordinator,
  isCliConversationActive,
  registerCliConversationProfileId,
} from '../components/chat-view/cliChatIntegration.ts'
import { submitMessage } from '../components/chat-view/submit-message.ts'
import { newInputMessage } from '../components/chat-view/useChatInput.ts'
import { withDraft } from '../components/chat-view/useComposedDrafts.ts'
import { DEFAULT_ASSISTANT_ID } from '../core/assistants/types.ts'
import type { CliConversationController, CliConversationSnapshot } from '../core/cli-runtime/conversation.ts'
import type { App } from '../platform/app.ts'
import { Modals } from '../platform/modals.ts'
import type { ComposeDraft } from '../shared/compose.ts'
import { openChat } from './open-chat.ts'
import { RemoteScope } from './remote-scope.ts'
import { AGENT_CONFIG, readSettings } from './settings.ts'
import { translate } from './words.ts'

/** What is asked in an embedded conversation. */
export interface EmbeddedMessage {
  text: string
  /** `agent` asks before it changes anything or runs a command, whatever mode the chat window is in. */
  mode: 'ask' | 'agent'
  /** Counts with the first message only; the default one without it. */
  assistantId?: string
  selection?: ComposeDraft['selection']
  /** Told to the model with this message, and not shown. */
  context?: string
}

/**
 * A new conversation with Topos's own agent, outside the chat window. It is
 * in the list of conversations from its first message on.
 * `ConversationTimeline` shows it; the input is its owner's.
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

export class EmbeddedChat implements EmbeddedConversation {
  readonly state = new Observable({ hasMessages: false, running: false })
  /** `null` until the first message. */
  readonly snapshot = new Observable<CliConversationSnapshot | null>(null)
  readonly app: App
  readonly scope: RemoteScope
  private readonly id = uuidv4()
  private controller?: CliConversationController
  private profileId?: string
  /** A message on its way to the agent. */
  private submission: Promise<void> | null = null
  private stops = 0
  private inChat = false
  private disposed = false

  constructor(private readonly ctx: Context) {
    const { connection } = ctx.agent
    connection.start()
    this.app = ctx.agent.createApp(new Modals())
    this.scope = new RemoteScope(connection)
  }

  async send(message: EmbeddedMessage): Promise<void> {
    if (this.disposed) return
    if (this.state.getSnapshot().running) throw new Error(translate(this.ctx)('chat.embedded.busy'))
    const submission = this.submit(message)
    this.submission = submission
    this.update()
    try {
      await submission
    } finally {
      if (this.submission === submission) this.submission = null
      this.update()
    }
  }

  stop(): void {
    void this.cancel().catch((error: unknown) => this.ctx.logger('agent').warn(error))
  }

  openInChat(): void {
    this.inChat = true
    // the list has it once the agent took the message
    const ready = (this.submission ?? Promise.resolve()).catch(() => {})
    void ready.then(() => openChat(this.ctx, this.ctx.agent.connection.conversation(this.id)?.id))
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    const over = this.inChat ? Promise.resolve(this.submission) : this.cancel()
    void over.catch((error: unknown) => this.ctx.logger('agent').warn(error)).finally(() => this.scope.dispose())
  }

  private async submit({ text, mode, assistantId, selection, context }: EmbeddedMessage): Promise<void> {
    const { ctx, app, scope, id } = this
    const { connection } = ctx.agent
    const { stops } = this
    const controller = (this.controller ??= this.begin(assistantId))
    await ctx.config.ready(AGENT_CONFIG)
    if (this.stops !== stops) return
    const settings = readSettings(ctx)
    const named = (settings.chatOptions.mentionDisplayMode ?? 'inline') === 'inline'
    connection.preferences.keepCliMode(id, RUNTIME, mode, false)
    await submitMessage(withDraft(newInputMessage(), { text, selection }, named ? mentionableNames(translate(ctx)).nameOf : null), {
      app,
      runtimeId: RUNTIME,
      profileId: this.profileId,
      controller,
      coordinator: getCliChatOperationCoordinator(controller),
      scope,
      settings,
      permissionProfile: { mode, yoloEnabled: false },
      conversationId: id,
      conversations: {
        getConversation: (id) => connection.conversation(id),
        createOrTouchCliConversation: (id, session) => connection.touchConversation(id, session),
        updateConversationTitle: (id, title) => connection.patchConversations([{ id, patch: { title } }]),
      },
      activeFile: app.workspace.getActiveFile(),
      context,
    })
  }

  private begin(assistantId?: string): CliConversationController {
    this.profileId = assistantId === DEFAULT_ASSISTANT_ID ? undefined : assistantId
    const controller = this.scope.createConversationRuntime(RUNTIME, this.profileId)
    if (this.profileId) registerCliConversationProfileId(controller, this.profileId)
    controller.bindConversation(this.id)
    const follow = () => {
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
