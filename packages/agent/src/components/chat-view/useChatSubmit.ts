import { type MutableRefObject, useCallback } from 'react'

import { useApp } from '../../contexts/app-context.tsx'
import { useLanguage } from '../../contexts/language-context.tsx'
import {
  type CliChatMode,
  type CliConversationController,
  type CliRuntimeId,
  type CliRuntimeScope,
  type CliSessionRef,
} from '../../core/cli-runtime/index.ts'
import type { AgentRemoteApi } from '../../shared/remote.ts'
import type { ConversationEntry } from '../../core/conversations/types.ts'
import { type TFile, notice } from '../../platform/app.ts'
import type { ChatSettings } from '../../settings/settings.ts'
import type { ChatUserMessage } from '../../types/chat.ts'
import type { ChatProject } from '../../types/project.types.ts'

import type { ChatUserInputProps } from './chat-input/ChatUserInput.tsx'
import type { SlashCommand } from './chat-input/plugins/mention/SkillSlashPlugin.tsx'
import { editorStateToPlainText } from './chat-input/utils/editor-state-to-plain-text.ts'
import {
  type CliChatOperationCoordinator,
  type CliChatOperationSnapshot,
  isCliConversationActive,
  prepareCliConversation,
} from './cliChatIntegration.ts'
import { submitMessage } from './submit-message.ts'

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
  nameConversation,
  openPanel,
}: UseChatSubmitParams) {
  const app = useApp()
  const { t, language } = useLanguage()

  const submit = async (message: ChatUserMessage) => {
    try {
      await submitMessage(message, {
        app,
        runtimeId,
        profileId,
        controller,
        coordinator,
        scope,
        settings,
        permissionProfile: { mode: chatMode, yoloEnabled: chatMode === 'plan' ? false : yoloEnabled },
        conversationId,
        conversations: { getConversation, createOrTouchCliConversation, updateConversationTitle, nameConversation },
        language,
        activeFile,
        project: conversationProjectRef.current,
        draftRevision: inputDraftRevisionRef.current,
        onAccepted: () => {
          const { acceptedDraft } = coordinator.getSnapshot()
          if (acceptedDraft && chatMountedRef.current) consumeAcceptedCliDraft(acceptedDraft)
        },
      })
    } catch (error) {
      notice(t('chat.cliSurface.submitError', 'Could not send the CLI message: {message}').replace('{message}', messageOf(error)))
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
