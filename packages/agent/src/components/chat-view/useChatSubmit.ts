import { type MutableRefObject, useCallback } from 'react'

import { useApp } from '../../contexts/app-context.tsx'
import { useLanguage } from '../../contexts/language-context.tsx'
import {
  type CliChatMode,
  type CliConversationController,
  type CliRuntimeId,
  type CliRuntimeScope,
  type CliSessionRef,
  buildCliEnvironmentContext,
  isFirstCliTurn,
} from '../../core/cli-runtime/index.ts'
import { findAssistant } from '../../core/assistants/types.ts'
import { DEFAULT_CHAT_TITLE_PROMPT } from '../../core/conversations/title-prompt.ts'
import type { AgentRemoteApi } from '../../shared/remote.ts'
import type { ConversationEntry } from '../../core/conversations/types.ts'
import { type App, type TFile, notice } from '../../platform/app.ts'
import type { ChatSettings } from '../../settings/settings.ts'
import type { ChatUserMessage } from '../../types/chat.ts'
import type { ChatProject } from '../../types/project.types.ts'
import { isUntitledConversationTitle, titleFromMessage } from '../../utils/chat/conversationTitle.ts'
import { getMentionableName } from '../../utils/chat/mentionable.ts'

import type { ChatUserInputProps } from './chat-input/ChatUserInput.tsx'
import type { SlashCommand } from './chat-input/plugins/mention/SkillSlashPlugin.tsx'
import { editorStateToPlainText } from './chat-input/utils/editor-state-to-plain-text.ts'
import {
  type CliChatOperationCoordinator,
  type CliChatOperationSnapshot,
  isCliConversationActive,
  prepareCliConversation,
  submitCliComposerTurn,
} from './cliChatIntegration.ts'

/** 是否告诉 Agent 正在看哪个文件：自带 Agent 由助手的设置决定，各家 CLI 一直带上。 */
export const seesCurrentFile = (app: App, runtimeId: CliRuntimeId, assistantId: string | undefined): boolean =>
  runtimeId !== 'topos' || findAssistant(app.assistants.getSnapshot(), assistantId).includeCurrentFile !== false

/** 是否告诉 Agent 当前时间，同上。 */
export const knowsTime = (app: App, runtimeId: CliRuntimeId, assistantId: string | undefined): boolean =>
  runtimeId !== 'topos' || findAssistant(app.assistants.getSnapshot(), assistantId).includeTime !== false

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error))

export type UseChatSubmitParams = {
  runtimeId: CliRuntimeId
  /** 自带 Agent 的助手。 */
  profileId: string | undefined
  controller: CliConversationController
  coordinator: CliChatOperationCoordinator
  scope: CliRuntimeScope
  settings: ChatSettings
  chatMode: CliChatMode
  yoloEnabled: boolean
  conversationId: string
  activeFile: TFile | null
  conversationProjectRef: MutableRefObject<ChatProject | null>
  chatMountedRef: MutableRefObject<boolean>
  inputDraftRevisionRef: MutableRefObject<number>
  getLatestInputMessage: () => ChatUserMessage
  consumeAcceptedCliDraft: (draft: NonNullable<CliChatOperationSnapshot['acceptedDraft']>) => void
  getConversation: (conversationId: string) => ConversationEntry | undefined
  createOrTouchCliConversation: (conversationId: string, session: CliSessionRef) => Promise<void>
  updateConversationTitle: (id: string, title: string) => Promise<void>
  syncCliConversationTitle: (ref: CliSessionRef, title: string) => void
  nameConversation: AgentRemoteApi['generateTitle']
  /** 打开插件管理、MCP 状态这类面板。 */
  openPanel: (command: SlashCommand) => void
}

/** 发送、停止、压缩上下文，以及 `/` 菜单里的原生动作。 */
export function useChatSubmit({
  runtimeId,
  profileId,
  controller,
  coordinator,
  scope,
  settings,
  chatMode,
  yoloEnabled,
  conversationId,
  activeFile,
  conversationProjectRef,
  chatMountedRef,
  inputDraftRevisionRef,
  getLatestInputMessage,
  consumeAcceptedCliDraft,
  getConversation,
  createOrTouchCliConversation,
  updateConversationTitle,
  syncCliConversationTitle,
  nameConversation,
  openPanel,
}: UseChatSubmitParams) {
  const app = useApp()
  const { t, language } = useLanguage()

  const submit = async (message: ChatUserMessage) => {
    /** Puts the conversation in the list, named after its first message. */
    const listConversation = async (sessionRef: CliSessionRef, { content, mentionables, selectedSkills }: ChatUserMessage) => {
      await createOrTouchCliConversation(conversationId, sessionRef)
      if (!isUntitledConversationTitle(getConversation(conversationId)?.title)) return
      const text = content ? editorStateToPlainText(content).trim() : ''
      const title = titleFromMessage(text) || (mentionables[0] ? getMentionableName(mentionables[0]) : '')
      if (title) {
        await updateConversationTitle(conversationId, title)
        syncCliConversationTitle(sessionRef, title)
      }
      const input =
        text || [...(selectedSkills ?? []).map((skill) => skill.name), ...mentionables.map((m) => getMentionableName(m))].join(', ')
      const { autoTitleEnabled, chatTitlePrompt } = settings.chatOptions
      if (autoTitleEnabled === false || !input) return
      // a model's name for it takes the place of the first words when it comes
      void nameConversation(conversationId, {
        input,
        prompt: chatTitlePrompt?.trim() || DEFAULT_CHAT_TITLE_PROMPT[language.startsWith('zh') ? 'zh' : 'en'],
        expected: title,
      }).catch((error: unknown) => console.warn(error))
    }
    const submission = coordinator.beginSubmission(inputDraftRevisionRef.current)
    if (!submission) return
    try {
      const environmentContext = await buildCliEnvironmentContext({
        app,
        runtimeId,
        currentFile: seesCurrentFile(app, runtimeId, profileId) ? activeFile : null,
        currentFileViewState: app.workspace.getActiveViewState(),
        firstTurn: isFirstCliTurn(controller.getSnapshot().messages),
        project: conversationProjectRef.current,
        systemPrompt: settings.systemPrompt,
      })
      const result = await submitCliComposerTurn({
        settings,
        scope,
        controller,
        runtimeId,
        userMessage: message,
        environmentContext,
        tellsTime: knowsTime(app, runtimeId, profileId),
        permissionProfile: {
          mode: chatMode,
          yoloEnabled: chatMode === 'plan' ? false : yoloEnabled,
        },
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
          if (!coordinator.markAccepted(submission.token, accepted) || !chatMountedRef.current) {
            return
          }
          const { acceptedDraft } = coordinator.getSnapshot()
          if (acceptedDraft) consumeAcceptedCliDraft(acceptedDraft)
        },
      })
      await listConversation(result.sessionRef, result.userMessage)
      if (result.overlayError) {
        console.warn('Failed to save CLI display metadata', result.overlayError)
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return
      notice(t('chat.cliSurface.submitError', 'Could not send the CLI message: {message}').replace('{message}', messageOf(error)))
    } finally {
      coordinator.finishSubmission(submission.token)
    }
  }

  const handleMainInputSubmit: ChatUserInputProps['onSubmit'] = (content) => {
    const draft = getLatestInputMessage()
    if (editorStateToPlainText(content).trim() === '' && draft.mentionables.length === 0 && (draft.selectedSkills?.length ?? 0) === 0) {
      return
    }
    // 正在运行时输入框里的内容原样留着
    if (isCliConversationActive(controller.getSnapshot())) return
    void submit({ ...draft, content })
  }

  const handleMainInputAbort = useCallback(() => {
    void coordinator.cancelCurrentOperation(controller).catch((error) => {
      notice(t('chat.cliSurface.cancelError', 'Could not stop the CLI run: {message}').replace('{message}', messageOf(error)))
    })
  }, [controller, coordinator, t])

  const compactContext = () => {
    const snapshot = controller.getSnapshot()
    if (isCliConversationActive(snapshot)) {
      notice(t('chat.compaction.runActive', '请等待当前回复完成后再压缩上下文。'))
      return
    }
    if (snapshot.messages.length === 0) {
      notice(t('chat.compaction.empty', '当前还没有可压缩的对话内容。'))
      return
    }
    void coordinator
      .transition(controller, async (isCurrent) => {
        await prepareCliConversation({
          controller,
          scope,
          runtimeId,
          settings,
          permissionProfile: {
            mode: chatMode,
            yoloEnabled: chatMode === 'plan' ? false : yoloEnabled,
          },
        })
        if (isCurrent()) await controller.compact()
      })
      .catch((error) => {
        notice(t('chat.compaction.failed', '上下文压缩失败，请稍后重试。'))
        console.error('Failed to compact native CLI context', error)
      })
  }

  const handleMainInputRunSlashCommand = (command: SlashCommand) => {
    if (command.id === 'compact-context') compactContext()
    else openPanel(command)
  }

  return {
    submit,
    handleMainInputSubmit,
    handleMainInputAbort,
    handleMainInputRunSlashCommand,
  }
}
