import {
  type CliConversationController,
  type CliPermissionProfileUpdate,
  type CliRuntimeId,
  type CliRuntimeScope,
  type CliSessionRef,
  buildCliEnvironmentContext,
  isFirstCliTurn,
} from '../../core/cli-runtime/index.ts'
import { findAssistant } from '../../core/assistants/types.ts'
import type { ConversationEntry } from '../../core/conversations/types.ts'
import type { App, TFile } from '../../platform/app.ts'
import type { ChatSettings } from '../../settings/settings.ts'
import type { ChatUserMessage } from '../../types/chat.ts'
import type { ChatProject } from '../../types/project.types.ts'
import { isUntitledConversationTitle, titleFromMessage } from '../../utils/chat/conversationTitle.ts'
import { getMentionableName } from '../../utils/chat/mentionable.ts'

import { editorStateToPlainText } from './chat-input/utils/editor-state-to-plain-text.ts'
import { type CliChatOperationCoordinator, submitCliComposerTurn } from './cliChatIntegration.ts'

/** 是否告诉 Agent 正在看哪个文件：自带 Agent 由助手的设置决定，各家 CLI 一直带上。 */
export const seesCurrentFile = (app: App, runtimeId: CliRuntimeId, assistantId: string | undefined): boolean =>
  runtimeId !== 'topos' || findAssistant(app.assistants.getSnapshot(), assistantId).includeCurrentFile !== false

/** 是否告诉 Agent 当前时间，同上。 */
export const knowsTime = (app: App, runtimeId: CliRuntimeId, assistantId: string | undefined): boolean =>
  runtimeId !== 'topos' || findAssistant(app.assistants.getSnapshot(), assistantId).includeTime !== false

export interface SubmitMessageOptions {
  app: App
  runtimeId: CliRuntimeId
  /** The assistant of Topos's own agent. */
  profileId: string | undefined
  controller: CliConversationController
  coordinator: CliChatOperationCoordinator
  scope: CliRuntimeScope
  settings: ChatSettings
  permissionProfile: CliPermissionProfileUpdate
  conversationId: string
  conversations: {
    getConversation(id: string): ConversationEntry | undefined
    createOrTouchCliConversation(id: string, session: CliSessionRef): Promise<void>
    updateConversationTitle(id: string, title: string): Promise<void>
  }
  activeFile: TFile | null
  project?: ChatProject | null
  /** Told to the agent with this message, and not shown. */
  context?: string
  draftRevision?: number
  onAccepted?(): void
}

/**
 * Send a message and put its conversation in the list. Settles once the agent
 * has taken it, or the person stopped it on the way; one that cannot be sent
 * rejects. While another is on its way nothing happens.
 */
export async function submitMessage(message: ChatUserMessage, options: SubmitMessageOptions): Promise<void> {
  const { app, runtimeId, profileId, controller, coordinator, scope, settings, conversationId, conversations, context } = options
  /** Puts the conversation in the list, named after its first message. */
  const listConversation = async (sessionRef: CliSessionRef, { content, mentionables }: ChatUserMessage) => {
    await conversations.createOrTouchCliConversation(conversationId, sessionRef)
    if (!isUntitledConversationTitle(conversations.getConversation(conversationId)?.title)) return
    const title =
      titleFromMessage(content ? editorStateToPlainText(content) : '') || (mentionables[0] ? getMentionableName(mentionables[0]) : '')
    if (!title) return
    await conversations.updateConversationTitle(conversationId, title)
    void scope.setSessionTitle(sessionRef, title).catch((error: unknown) => console.warn('Failed to name the CLI session', error))
  }
  const submission = coordinator.beginSubmission(options.draftRevision ?? 0)
  if (!submission) return
  try {
    const environmentContext = await buildCliEnvironmentContext({
      app,
      runtimeId,
      currentFile: seesCurrentFile(app, runtimeId, profileId) ? options.activeFile : null,
      currentFileViewState: app.workspace.getActiveViewState(),
      firstTurn: isFirstCliTurn(controller.getSnapshot().messages),
      project: options.project,
      systemPrompt: settings.systemPrompt,
    })
    if (context) environmentContext.push({ type: 'text', text: context })
    const result = await submitCliComposerTurn({
      settings,
      scope,
      controller,
      runtimeId,
      userMessage: message,
      environmentContext,
      tellsTime: knowsTime(app, runtimeId, profileId),
      permissionProfile: options.permissionProfile,
      signal: submission.signal,
      onSendStarted: () => {
        if (!coordinator.markSending(submission.token)) return false
        // an ACP agent takes the message only by ending its turn: until then the conversation would be nowhere to be found
        const { sessionRef } = controller.getSnapshot()
        if (sessionRef) void listConversation(sessionRef, message).catch((error: unknown) => console.warn(error))
        return true
      },
      onPresented: (presented) => coordinator.markPresented(submission.token, presented),
      onAccepted: (accepted) => {
        if (coordinator.markAccepted(submission.token, accepted)) options.onAccepted?.()
      },
    })
    await listConversation(result.sessionRef, result.userMessage)
    if (result.overlayError) console.warn('Failed to save CLI display metadata', result.overlayError)
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return
    throw error
  } finally {
    coordinator.finishSubmission(submission.token)
  }
}
