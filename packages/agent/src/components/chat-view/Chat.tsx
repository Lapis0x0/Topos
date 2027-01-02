import { useReducedMotion } from 'framer-motion'
import { useInputOverlayHeight } from './useInputOverlayHeight.ts'
import { TodoListPanel } from './TodoListPanel.tsx'
import { openClaudePlugins } from '../modals/ClaudePluginManagerModal.tsx'
import { openMcpServers } from '../modals/McpServerStatusModal.tsx'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'

import type { AgentConnection, Followed } from '../../client/connection.ts'
import { useApp } from '../../contexts/app-context.tsx'
import { useLanguage } from '../../contexts/language-context.tsx'
import { useSettings } from '../../contexts/settings-context.tsx'
import { type AgentConversationRunSummary, buildRunSummary } from '../../core/agent/run-summary.ts'
import { type CliRuntimeId, type CliRuntimeScope, RUNTIME_CAPABILITIES } from '../../core/cli-runtime/index.ts'
import type { ConversationEntry } from '../../core/conversations/types.ts'
import { useConversationList } from '../../hooks/useConversationList.ts'
import type { ComposeDraft } from '../../shared/compose.ts'
import type { MentionableAssistantQuote } from '../../types/mentionable.ts'
import type { ChatProject } from '../../types/project.types.ts'
import { getConversationDisplayTitle } from '../../utils/chat/conversationTitle.ts'
import { getMentionableKey, serializeMentionable } from '../../utils/chat/mentionable.ts'

import { type AgentRef, agentOf, getAgentRuntimeId, parseAgentRef, serializeAgentRef } from './agent-picker/agentRef.ts'
import { useAgentSwitching } from './agent-picker/useAgentSwitching.ts'
import { selectProjectConversations } from './chat-history-list.ts'
import { chatModesOf, type YoloByMode } from './chat-input/ChatModeSelect.tsx'
import ChatUserInput from './chat-input/ChatUserInput.tsx'
import { CliRuntimeControls, resolveCliSelectedModel } from './chat-input/CliRuntimeControls.tsx'
import MentionableBadge, { selectBadgeMentionables } from './chat-input/MentionableBadge.tsx'
import type { SlashCommand } from './chat-input/plugins/mention/SkillSlashPlugin.tsx'
import { AgentSwitcher, ChatHeader, type ChatHeaderProps } from './ChatHeader.tsx'
import CliChatSurface from './CliChatSurface.tsx'
import type { PrePlanCliModeEntry } from './cliRuntimePreferences.ts'
import type { ChatContextUsage } from './ContextUsagePopover.tsx'
import { ProjectHomeBody, ProjectHomeHeader } from './projects/ProjectHome.tsx'
import { confirmDeleteProject, openProjectSettings as showProjectSettings } from './projects/ProjectSettingsModal.tsx'
import { useConversationProject } from './projects/useConversationProject.ts'
import { ChatSidebar, type ChatSidebarHandle } from './sidebar/ChatSidebar.tsx'
import { useChatSidebarLayout } from './sidebar/useChatSidebarLayout.ts'
import { newInputMessage, type SavedDraft, useChatInput } from './useChatInput.ts'
import { useChatNavigation } from './useChatNavigation.ts'
import { useMentionableName } from './chat-input/useMentionableName.ts'
import { useComposedDrafts } from './useComposedDrafts.ts'
import { notice } from '../../platform/app.ts'
import { useChatSubmit } from './useChatSubmit.ts'
import { useCliRuntimeOrchestration } from './useCliRuntimeOrchestration.ts'
import { useContentEnterFade } from './useContentEnterFade.ts'
import { type ConversationActions, useConversationMenu } from './useConversationMenu.tsx'

const EMPTY_MESSAGES: never[] = []
const EMPTY_SELECTED_SKILLS: never[] = []

const noop = (): void => undefined

/** 正在看的文件，没有时是最近看过的那个；对话自己在前面时不算换了文件。 */
function useActiveFile() {
  const app = useApp()
  const [file, setFile] = useState(() => app.workspace.getActiveFile())
  useEffect(() => app.workspace.onActiveFileChange(() => setFile(app.workspace.getActiveFile())), [app])
  return file
}

export type ChatProps = {
  connection: AgentConnection
  /** 其他插件交来的草稿，由这个窗口取走。 */
  drafts: Followed<readonly ComposeDraft[]>
  scope: CliRuntimeScope
  /** 一开始就要显示的对话，它在列表里。 */
  initialConversation: ConversationEntry | undefined
  /** 视图的地址指着的对话；地址从外面换了就去打开它。 */
  requestedConversationId: string | undefined
  pageHeader: ChatHeaderProps['pageHeader']
  /** 上次关上时输入框里还没发出去的内容，以及它变了之后怎么记下来。 */
  savedDraft: SavedDraft | undefined
  onDraftChange: (draft: SavedDraft | undefined) => void
  /** 显示着的对话换了，还没发出第一条消息的新对话是 undefined。 */
  onConversationChange: (conversationId: string | undefined) => void
}

export function Chat({
  connection,
  drafts,
  scope,
  initialConversation,
  requestedConversationId,
  pageHeader,
  savedDraft,
  onDraftChange,
  onConversationChange,
}: ChatProps) {
  const app = useApp()
  const { t } = useLanguage()
  const { settings, updateSettings } = useSettings()
  const reduceMotion = useReducedMotion()
  const [containerElement, setContainerElement] = useState<HTMLDivElement | null>(null)
  const shellRef = useRef<HTMLDivElement>(null)
  const sidebarLayout = useChatSidebarLayout(app, shellRef)
  const sidebarHandleRef = useRef<ChatSidebarHandle | null>(null)
  /** 对话区窄：右侧栏里，或分屏分得很细 */
  const isNarrow = sidebarLayout.layout === 'drawer'

  const chatMountedRef = useRef(true)
  useEffect(() => {
    chatMountedRef.current = true
    return () => {
      chatMountedRef.current = false
    }
  }, [])

  const {
    chatList,
    getConversation,
    createOrTouchCliConversation,
    updateConversationTitle,
    toggleConversationPinned,
    setConversationProject,
    placeConversation,
    clearConversationsProject,
    deleteConversation,
  } = useConversationList(connection)

  // === 正在用的 CLI ===
  const [initialAgent] = useState<AgentRef>(() => {
    const session = initialConversation?.cliSession
    if (session) {
      return agentOf(session.runtimeId, session.profileId)
    }
    const last = settings.chatOptions.lastAgent
    const installed = scope.getInstalledRuntimes()
    const ref = last ? parseAgentRef(last) : null
    if (ref && installed?.has(getAgentRuntimeId(ref)) !== false) return ref
    const [first = 'topos'] = installed ?? []
    return agentOf(first)
  })
  const [activeRuntimeId, setActiveRuntimeId] = useState<CliRuntimeId>(() => getAgentRuntimeId(initialAgent))
  const activeRuntimeIdRef = useRef(activeRuntimeId)
  const cliModeRequestGenerationRef = useRef(0)
  const prePlanCliModeByConversationRef = useRef(new Map<string, PrePlanCliModeEntry>())

  const {
    inputMessage,
    inputRef,
    inputReplacementVersion,
    inputDraftRevisionRef,
    getLatestInputMessage,
    getLatestInputContent,
    replaceInputMessage,
    focusMainInput,
    handleQuoteAssistantSelection,
    handleDeleteAssistantQuote,
    handleMainInputChange,
    handleMainInputMentionablesChange,
    handleMainInputMentionableDelete,
    handleMainInputSkillsChange,
  } = useChatInput(app, activeRuntimeId, { savedDraft, onDraftChange })

  const activeFile = useActiveFile()
  const conversationProjectRef = useRef<ChatProject | null>(null)
  const getConversationProject = useCallback(() => conversationProjectRef.current, [])

  const {
    cliPreferenceSettingsRef,
    syncCliConversationTitle,
    cliChatMode,
    cliYoloEnabled,
    shownChatMode,
    cliConversationController,
    setCliConversationController,
    cliConversationId,
    setCliConversationId,
    activeCliConversationSnapshot,
    isCliRunActive,
    cliOperationCoordinator,
    cliOperationSnapshot,
    cliSubmissionPending,
    cliTransitioning,
    cliModelCatalog,
    cliSkillEntries,
    refreshCliSkills,
    transitionCliSession,
    createFreshCliConversation,
    activeProfileId,
    setActiveProfileId,
    switchProfile,
    consumeAcceptedCliDraft,
    consumePresentedCliDraft,
    handleCliModeSelectChange,
    handleCliYoloChange,
    handleClaudePlanShortcut,
    cliChatRuntimeActions,
    handleCliModelChange,
    handleCliReasoningEffortChange,
    handleCliDefaultModelToggle,
    handleCliUserMessageRewrite,
  } = useCliRuntimeOrchestration({
    app,
    t,
    settings,
    updateSettings,
    cliRuntimeScope: scope,
    createOrTouchCliConversation,
    activeRuntimeId,
    initialActiveRuntimeId: activeRuntimeId,
    initialProfileId: initialAgent.kind === 'topos' ? initialAgent.profileId : undefined,
    activeRuntimeIdRef,
    setActiveRuntimeId,
    cliModeRequestGenerationRef,
    prePlanCliModeByConversationRef,
    chatMountedRef,
    seededCliSessionRef: initialConversation?.cliSession,
    seededCliConversationId: initialConversation?.id,
    preferencesStore: connection.preferences,
    getLatestInputMessage,
    replaceInputMessage,
    buildNewInputMessage: newInputMessage,
    commitSentSelectionHighlights: noop,
    inputDraftRevisionRef,
    activeFile,
    getConversationProject,
  })

  const isPersisted = chatList.some((chat) => chat.id === cliConversationId)
  const { project: conversationProject, enterProject } = useConversationProject({
    projects: settings.projects,
    chatList,
    conversationId: cliConversationId,
    setConversationProject,
  })
  conversationProjectRef.current = conversationProject
  const projectConversations = useMemo(
    () => (conversationProject ? selectProjectConversations(chatList, conversationProject.id) : []),
    [chatList, conversationProject],
  )

  const { handleRuntimeChange, handleNewChat, handleLoadConversation } = useChatNavigation({
    scope,
    settings,
    activeRuntimeId,
    activeRuntimeIdRef,
    setActiveRuntimeId,
    chatMountedRef,
    cliModeRequestGenerationRef,
    prePlanCliModeByConversationRef,
    preferencesStore: connection.preferences,
    cliPreferenceSettingsRef,
    cliModelCatalog,
    activeProfileId,
    setActiveProfileId,
    setCliConversationController,
    setCliConversationId,
    transitionCliSession,
    createFreshCliConversation,
    getConversation,
    createOrTouchCliConversation,
  })

  // === 视图的地址 ===
  const shownConversationId = isPersisted ? cliConversationId : undefined
  const reportedConversationIdRef = useRef(initialConversation?.id)
  useEffect(() => {
    if (reportedConversationIdRef.current === shownConversationId) return
    reportedConversationIdRef.current = shownConversationId
    onConversationChange(shownConversationId)
  }, [onConversationChange, shownConversationId])
  useEffect(() => {
    if (!requestedConversationId || requestedConversationId === reportedConversationIdRef.current) {
      return
    }
    reportedConversationIdRef.current = requestedConversationId
    void handleLoadConversation(requestedConversationId)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 只跟着地址走：打开对话的函数换了不是又要打开一次
  }, [requestedConversationId])

  const { currentAgent, switchAgent, startNewChatWithAgent } = useAgentSwitching({
    activeRuntimeId,
    activeProfileId,
    handleRuntimeChange,
    handleNewChat,
    switchProfile,
  })
  // 下一次打开对话时用的 Agent
  const currentAgentKey = serializeAgentRef(currentAgent)
  useEffect(() => {
    if (cliPreferenceSettingsRef.current.chatOptions.lastAgent === currentAgentKey) return
    void updateSettings((current) => ({
      ...current,
      chatOptions: { ...current.chatOptions, lastAgent: currentAgentKey },
    })).catch((error: unknown) => {
      console.error('Failed to remember the agent', error)
    })
  }, [cliPreferenceSettingsRef, currentAgentKey, updateSettings])

  const openPanel = (command: SlashCommand) => {
    const isActive = () => activeRuntimeIdRef.current === activeRuntimeId
    const controller = cliConversationController
    if (command.id === 'open-plugin-manager') openClaudePlugins(app, t, { scope, controller, isActive, refreshCliSkills })
    else openMcpServers(app, t, { runtimeId: activeRuntimeId, controller, isActive })
  }
  const { submit, handleMainInputSubmit, handleMainInputAbort, handleMainInputRunSlashCommand } = useChatSubmit({
    runtimeId: activeRuntimeId,
    profileId: activeProfileId,
    controller: cliConversationController,
    coordinator: cliOperationCoordinator,
    scope,
    settings,
    chatMode: cliChatMode,
    yoloEnabled: cliYoloEnabled,
    conversationId: cliConversationId,
    activeFile,
    conversationProjectRef,
    chatMountedRef,
    inputDraftRevisionRef,
    getLatestInputMessage,
    consumeAcceptedCliDraft,
    getConversation,
    createOrTouchCliConversation,
    updateConversationTitle,
    nameConversation: connection.api.generateTitle,
    openPanel,
  })

  const { nameOf } = useMentionableName()
  useComposedDrafts({
    drafts,
    nameOf: (settings.chatOptions.mentionDisplayMode ?? 'inline') === 'inline' ? nameOf : null,
    hasMessages: isPersisted || !!activeCliConversationSnapshot?.messages.length,
    isRunning: isCliRunActive,
    isBusy: cliTransitioning || cliSubmissionPending,
    startNewChat: handleNewChat,
    getLatestInputMessage,
    replaceInputMessage,
    focusMainInput,
    submit,
  })

  // === 对话的标题 ===
  const currentConversationTitle = getConversationDisplayTitle(
    chatList.find((chat) => chat.id === cliConversationId)?.title,
    t('chat.untitledConversation', 'New chat'),
  )
  const [isRenamingTitle, setIsRenamingTitle] = useState(false)
  useEffect(() => {
    setIsRenamingTitle(false)
  }, [cliConversationId])
  const renameConversation = useCallback(
    async (conversationId: string, title: string) => {
      const session = getConversation(conversationId)?.cliSession
      await updateConversationTitle(conversationId, title)
      if (session) syncCliConversationTitle(session, title)
    },
    [getConversation, syncCliConversationTitle, updateConversationTitle],
  )

  const deleteConversationWithCleanup = useCallback(
    async (conversationId: string) => {
      await deleteConversation(conversationId)
      if (conversationId === cliConversationId) handleNewChat()
    },
    [cliConversationId, deleteConversation, handleNewChat],
  )

  const exportConversation = useCallback(
    async (conversationId: string) => {
      const { chatExportIncludeThinking, chatExportIncludeToolCalls } = settings.chatOptions
      try {
        const path = await connection.api.exportConversation(conversationId, {
          includeThinking: chatExportIncludeThinking ?? false,
          includeToolCalls: chatExportIncludeToolCalls ?? false,
        })
        notice(t('sidebar.chat.exportSuccess', 'Exported chat to {path}').replace('{path}', path), path)
      } catch (error) {
        console.error('Failed to export conversation', error)
        notice(t('sidebar.chat.exportError', 'Could not export conversation'))
      }
    },
    [connection, settings.chatOptions, t],
  )

  // === 项目 ===

  // 进入项目：用项目的默认 Agent 开一个归入该项目的新对话。默认 Agent 用不了
  // 时，就用当前 Agent。
  const openProject = useCallback(
    (project: ChatProject) => {
      // 已经停在这个项目的主页上（项目里还没落盘的新对话），不再重开一个：
      // 重开会换掉对话，并把 Agent 重置回项目默认
      if (!isPersisted && conversationProjectRef.current?.id === project.id) {
        focusMainInput()
        return
      }
      enterProject(project.id)
      const ref = project.defaultAgent ? parseAgentRef(project.defaultAgent) : null
      if (ref && scope.getInstalledRuntimes()?.has(getAgentRuntimeId(ref))) {
        startNewChatWithAgent(ref)
      } else {
        handleNewChat()
      }
      focusMainInput()
    },
    [enterProject, focusMainInput, handleNewChat, isPersisted, scope, startNewChatWithAgent],
  )
  const startGlobalNewChat = useCallback(() => {
    enterProject(null)
    handleNewChat()
  }, [enterProject, handleNewChat])
  const startGlobalNewChatWithAgent = useCallback(
    (ref: AgentRef) => {
      enterProject(null)
      startNewChatWithAgent(ref)
    },
    [enterProject, startNewChatWithAgent],
  )
  const deleteProject = useCallback(
    (project: ChatProject) => {
      clearConversationsProject(project.id)
        .then(() =>
          updateSettings((current) => ({
            ...current,
            projects: (current.projects ?? []).filter((item) => item.id !== project.id),
          })),
        )
        .catch((error: unknown) => {
          console.error('Failed to delete project', error)
        })
    },
    [clearConversationsProject, updateSettings],
  )
  // 新建 / 编辑项目。新建保存后直接进入这个项目。
  const openProjectSettings = useCallback(
    (project?: ChatProject) =>
      showProjectSettings(app, t, {
        project,
        cliRuntimeScope: scope,
        onSaved: (saved) => {
          if (!project) openProject(saved)
        },
        onDelete: deleteProject,
      }),
    [app, deleteProject, openProject, scope, t],
  )

  // === 侧边栏 ===
  const runs = useSyncExternalStore(connection.runs.subscribe, connection.runs.getSnapshot)
  const runSummariesByConversationId = useMemo(
    () => new Map<string, AgentConversationRunSummary>(runs.map((run) => [run.conversationId, buildRunSummary(run)])),
    [runs],
  )
  // 一条对话列在哪里——侧边栏、项目主页——都是同一组动作
  const conversationActions: ConversationActions = {
    onMoveToProject: setConversationProject,
    onDeleteConversation: deleteConversationWithCleanup,
    onUpdateTitle: renameConversation,
    onExportConversation: exportConversation,
  }
  const sidebar = (
    <ChatSidebar
      layout={sidebarLayout.layout}
      drawerOpen={sidebarLayout.drawerOpen}
      onCloseDrawer={sidebarLayout.closeDrawer}
      onToggle={sidebarLayout.toggle}
      registerSidebar={sidebarLayout.registerSidebar}
      resizeHandleProps={sidebarLayout.resizeHandleProps}
      onNewChat={startGlobalNewChat}
      onNewChatWithAgent={startGlobalNewChatWithAgent}
      projects={settings.projects}
      currentProjectId={conversationProject?.id}
      onOpenProject={openProject}
      onOpenProjectSettings={openProjectSettings}
      onDeleteProject={(project) => confirmDeleteProject(app, t, () => deleteProject(project))}
      onPlaceConversation={placeConversation}
      cliRuntimeScope={scope}
      chatList={chatList}
      currentConversationId={cliConversationId}
      runSummariesByConversationId={runSummariesByConversationId}
      onSelectConversation={handleLoadConversation}
      conversationActions={conversationActions}
      onTogglePinned={toggleConversationPinned}
      handleRef={sidebarHandleRef}
    />
  )

  // === 空白页和项目主页 ===
  // 已有的对话正在读回来时也没有消息，但不是空白页
  const isEmpty = !isPersisted && (activeCliConversationSnapshot?.messages.length ?? 0) === 0 && !isCliRunActive
  const workspaceTitleParts = t('chat.emptyState.workspaceTitle', '今天想在 {vaultName} 中做点什么？').split('{vaultName}')
  const emptyStateTitle = isNarrow ? (
    t(activeRuntimeId === 'topos' ? 'chat.emptyState.toposTitle' : 'chat.cliSurface.emptyTitle')
  ) : (
    <>
      {workspaceTitleParts[0]}
      <span className="topos-agent-chat-empty-state-vault-name">{app.vault.getName()}</span>
      {workspaceTitleParts.slice(1).join('{vaultName}')}
    </>
  )
  // 项目主页：页头作为空状态放在输入框上方；主体（对话列表与右栏）在宽屏时
  // 放到输入框下方的空白区域，窄屏时接在页头下面
  const projectHomeHeader = conversationProject ? (
    <ProjectHomeHeader
      project={conversationProject}
      conversations={projectConversations}
      runSummariesByConversationId={runSummariesByConversationId}
      onOpenSettings={() => openProjectSettings(conversationProject)}
      agentSwitcher={
        isNarrow ? undefined : (
          <AgentSwitcher
            currentAgent={currentAgent}
            onSwitchAgent={switchAgent}
            cliRuntimeScope={scope}
            className="topos-agent-project-home-agent"
            align="end"
          />
        )
      }
    />
  ) : null
  const projectHomeBody = conversationProject ? (
    <ProjectHomeBody
      project={conversationProject}
      conversations={projectConversations}
      runSummariesByConversationId={runSummariesByConversationId}
      onSelectConversation={(conversationId) => void handleLoadConversation(conversationId)}
      projects={settings.projects ?? []}
      conversationActions={conversationActions}
    />
  ) : null
  const emptyStateOverride = conversationProject
    ? {
        content: isNarrow ? (
          <>
            {projectHomeHeader}
            {projectHomeBody}
          </>
        ) : (
          projectHomeHeader
        ),
      }
    : undefined
  // 宽屏的项目主页：主体在输入框下方，Agent 选择器在输入框右上角（窄屏时项目
  // 主页整页在输入框上方滚动，选择器留在顶部栏）
  const isWideProjectHome = conversationProject !== null && isEmpty && !isNarrow
  // 宽屏的项目主页整页滚动，滚动的是对话容器自己。容器不随对话重新挂载，换到
  // 另一个项目主页时从头开始
  useLayoutEffect(() => {
    if (isWideProjectHome && containerElement) containerElement.scrollTop = 0
  }, [cliConversationId, containerElement, isWideProjectHome])
  useContentEnterFade(
    containerElement,
    {
      empty: isEmpty,
      projectId: conversationProject?.id ?? null,
      conversationId: cliConversationId,
    },
    reduceMotion ?? false,
  )

  // === 顶部栏 ===
  const contextUsage = useMemo<ChatContextUsage | undefined>(() => {
    const usage = activeCliConversationSnapshot?.contextUsage
    if (!usage) return undefined
    return {
      promptTokens: usage.promptTokens,
      maxContextTokens: usage.maxContextTokens,
      cacheHitRate: usage.cacheHitRate,
      label: t('chat.contextUsage', '上下文窗口占用'),
      categories: usage.categories,
    }
  }, [activeCliConversationSnapshot?.contextUsage, t])
  // 顶部栏的 ⋯ 和侧边栏里右键是同一份菜单；改名在顶部栏里原地编辑
  const conversationMenu = useConversationMenu({
    conversations: chatList,
    projects: settings.projects ?? [],
    actions: conversationActions,
    onTogglePinned: toggleConversationPinned,
    onRename: () => setIsRenamingTitle(true),
  })
  const header = (
    <ChatHeader
      isSidebarPlacement={isNarrow}
      pageHeader={pageHeader}
      currentAgent={currentAgent}
      onSwitchAgent={switchAgent}
      cliRuntimeScope={scope}
      modelLabel={
        resolveCliSelectedModel(activeCliConversationSnapshot?.configuration ?? null, cliModelCatalog.get(activeRuntimeId)).selected
          ?.label ?? null
      }
      showAgentSwitcher={!isWideProjectHome}
      title={currentConversationTitle}
      canRename={isPersisted}
      renaming={isRenamingTitle}
      onRenamingChange={setIsRenamingTitle}
      onRename={(title) => renameConversation(cliConversationId, title)}
      project={conversationProject}
      onOpenProject={openProject}
      onOpenMenu={(element) =>
        conversationMenu.openId ? conversationMenu.close() : isPersisted && conversationMenu.open(cliConversationId, { element })
      }
      contextUsage={contextUsage}
      handleNewChat={handleNewChat}
      onOpenSidebar={isNarrow ? sidebarLayout.toggle : undefined}
    />
  )

  // === 输入框 ===
  const capabilities = RUNTIME_CAPABILITIES[activeRuntimeId]
  const isBusy = cliSubmissionPending || isCliRunActive || cliTransitioning
  const yoloByMode = useMemo<YoloByMode>(() => ({ agent: cliYoloEnabled }), [cliYoloEnabled])
  const nativeSlashCommands = useMemo<SlashCommand[]>(
    () => [
      ...(capabilities.supportsContextCompaction
        ? [
            {
              id: 'compact-context',
              name: t('chat.slashCommands.compact.label', '压缩上下文'),
              description: t('chat.slashCommands.compact.description', '手动压缩较早对话历史，并在新的上下文窗口中继续当前任务。'),
            } as const,
          ]
        : []),
      ...(capabilities.hasPluginManagement
        ? [
            {
              id: 'open-plugin-manager',
              name: t('chat.slashCommands.openPluginManager.label', '插件管理'),
              description: t(
                'chat.slashCommands.openPluginManager.description',
                '管理已安装的 Claude Code 插件，或从 Marketplace 安装新插件。',
              ),
            } as const,
          ]
        : []),
      ...(capabilities.hasNativeMcpPanel
        ? [
            {
              id: 'open-mcp-servers',
              name: t('chat.slashCommands.openMcpServers.label', 'MCP 服务器'),
              description: t('chat.slashCommands.openMcpServers.description', '查看当前会话加载的 MCP 服务器状态。'),
            } as const,
          ]
        : []),
    ],
    [capabilities, t],
  )
  const [inputOverlayHeight, setInputOverlay] = useInputOverlayHeight()
  const badgeMentionables = selectBadgeMentionables(inputMessage.mentionables, settings.chatOptions.mentionDisplayMode ?? 'inline')
  const mainInputFooter = (
    <div className="topos-agent-chat-input-wrapper">
      <div ref={setInputOverlay} className="topos-agent-chat-input-overlay">
        <TodoListPanel key={cliConversationId} messages={activeCliConversationSnapshot?.messages ?? EMPTY_MESSAGES} />
      </div>
      {badgeMentionables.length > 0 ? (
        <div className="topos-agent-chat-user-input-files">
          {badgeMentionables.map((mentionable) => (
            <MentionableBadge
              key={getMentionableKey(serializeMentionable(mentionable))}
              mentionable={mentionable}
              onDelete={() => handleMainInputMentionableDelete(mentionable)}
              onClick={noop}
            />
          ))}
        </div>
      ) : null}
      <ChatUserInput
        key={inputMessage.id}
        ref={inputRef}
        initialSerializedEditorState={null}
        getInitialSerializedEditorState={getLatestInputContent}
        replacementVersion={inputReplacementVersion}
        onChange={handleMainInputChange}
        onSubmit={handleMainInputSubmit}
        onFocus={noop}
        mentionables={inputMessage.mentionables}
        setMentionables={handleMainInputMentionablesChange}
        selectedSkills={inputMessage.selectedSkills ?? EMPTY_SELECTED_SKILLS}
        setSelectedSkills={handleMainInputSkillsChange}
        allowImageAttachments={capabilities.supportsImageAttachments}
        skillEntries={cliSkillEntries}
        runtimeControls={
          <CliRuntimeControls
            configuration={activeCliConversationSnapshot?.configuration ?? null}
            cachedModels={cliModelCatalog.get(activeRuntimeId)}
            runtimeId={activeRuntimeId}
            disabled={isBusy}
            onModelChange={handleCliModelChange}
            onReasoningEffortChange={handleCliReasoningEffortChange}
            defaultModelId={settings.chatOptions.cliModelIdByRuntime?.[activeRuntimeId] ?? null}
            // 自带 Agent 的默认模型在助手和设置里选
            onToggleDefaultModel={activeRuntimeId === 'topos' ? undefined : handleCliDefaultModelToggle}
          />
        }
        autoFocus
        hideBadgeMentionables
        displayMentionables={inputMessage.mentionables}
        onDeleteFromAll={handleMainInputMentionableDelete}
        currentChatMode={shownChatMode}
        onSelectChatModeForConversation={handleCliModeSelectChange}
        chatMode={shownChatMode}
        onChatModeChange={handleCliModeSelectChange}
        chatModeOptions={chatModesOf(capabilities)}
        yoloByMode={yoloByMode}
        // CLI 只有 Agent（和不带开关的 Plan），只有一个信任开关
        onYoloChange={(_mode, enabled) => handleCliYoloChange(enabled)}
        showYoloToggle={capabilities.showsYoloToggle && !capabilities.supportsAskMode}
        onEditorKeyDown={handleClaudePlanShortcut}
        enableResize
        onRunSlashCommand={handleMainInputRunSlashCommand}
        nativeSlashCommands={nativeSlashCommands}
        isGenerating={isBusy}
        onAbort={handleMainInputAbort}
        showQuickAccess={isEmpty && !isNarrow && !conversationProject}
      />
    </div>
  )

  return (
    <div ref={shellRef} className={`topos-agent-chat-shell topos-agent-chat-shell--${sidebarLayout.layout}`}>
      {sidebar}
      {conversationMenu.element}
      <div
        ref={setContainerElement}
        className={`topos-agent-chat-container ${
          isNarrow ? 'topos-agent-chat-container--sidebar' : 'topos-agent-chat-container--centered'
        }${isEmpty ? ' topos-agent-chat-container--empty-state' : ''}${
          isWideProjectHome ? ' topos-agent-chat-container--project-home topos-agent-scrollbar-autohide' : ''
        }`}
        style={{ zoom: settings.chatOptions.chatFontScale }}
      >
        {header}
        {activeCliConversationSnapshot ? (
          <CliChatSurface
            key={activeCliConversationSnapshot.surfaceId}
            snapshot={activeCliConversationSnapshot}
            cliRuntimeScope={scope}
            presentedDraft={cliOperationSnapshot.presentedDraft}
            showEmptyState={isEmpty}
            actions={cliChatRuntimeActions}
            footerContent={mainInputFooter}
            bottomSpacerHeight={inputOverlayHeight}
            emptyStateTitle={emptyStateTitle}
            emptyStateOverride={emptyStateOverride}
            onRewriteUserMessage={handleCliUserMessageRewrite}
            onPresentedDraftHandled={consumePresentedCliDraft}
            cachedModels={cliModelCatalog.get(activeRuntimeId) ?? []}
            assistantQuotes={inputMessage.mentionables.filter(
              (mentionable): mentionable is MentionableAssistantQuote => mentionable.type === 'assistant-quote',
            )}
            onQuoteAssistantSelection={handleQuoteAssistantSelection}
            onDeleteAssistantQuote={handleDeleteAssistantQuote}
          />
        ) : null}
        {isWideProjectHome ? <div className="topos-agent-project-home-below">{projectHomeBody}</div> : null}
      </div>
    </div>
  )
}
