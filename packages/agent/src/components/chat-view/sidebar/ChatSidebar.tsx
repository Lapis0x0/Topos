import { ChevronDown, PanelLeft, SquarePen } from '../../../platform/icons.tsx'
import { Platform, Scope } from '../../../platform/app.ts'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'

import { useApp } from '../../../contexts/app-context.tsx'
import { useLanguage } from '../../../contexts/language-context.tsx'
import type { AgentConversationRunSummary } from '../../../core/agent/run-summary.ts'
import type { CliRuntimeScope } from '../../../core/cli-runtime/index.ts'
import type { ConversationEntry } from '../../../core/conversations/types.ts'
import type { ConversationPlacement } from '../../../core/conversations/types.ts'
import type { ChatProject } from '../../../types/project.types.ts'
import { AgentPicker } from '../agent-picker/AgentPicker.tsx'
import type { AgentRef } from '../agent-picker/agentRef.ts'
import { ChatHistoryList } from '../ChatHistoryList.tsx'
import type { ConversationActions } from '../useConversationMenu.tsx'

import { PinnedAgents } from './PinnedAgents.tsx'
import { DROP_HISTORY_ATTRIBUTE, animateListChange } from './sidebarListMotion.ts'
import { RailProjects, SidebarProjects } from './SidebarProjects.tsx'
import { SidebarSearch } from './SidebarSearch.tsx'
import { SIDEBAR_FADE_ATTRIBUTE, SIDEBAR_ITEM_ATTRIBUTE, playSearchShift } from './sidebarToggleMotion.ts'
import type { ChatSidebarLayout, ChatSidebarResizeHandleProps } from './useChatSidebarLayout.ts'
import { useSidebarConversationSort } from './useSidebarConversationSort.ts'

export type ChatSidebarHandle = {
  /** 让侧边栏可见（展开窄轨 / 打开抽屉）并唤出历史搜索。 */
  openSearch: () => void
}

type ChatSidebarProps = {
  layout: ChatSidebarLayout
  drawerOpen: boolean
  onCloseDrawer: () => void
  onToggle: () => void
  /** 侧边栏元素挂上 / 卸下时回调，宽度由布局 hook 直接写在元素上 */
  registerSidebar: (element: HTMLElement | null) => void
  /** 常驻列、抽屉右边缘的拖拽把手，拖动调整宽度 */
  resizeHandleProps: ChatSidebarResizeHandleProps
  onNewChat: () => void
  /** 新对话菜单、钉住的 Agent：用指定的 Agent 开新对话 */
  onNewChatWithAgent: (ref: AgentRef) => void
  cliRuntimeScope: CliRuntimeScope
  chatList: ConversationEntry[]
  currentConversationId: string
  runSummariesByConversationId: Map<string, AgentConversationRunSummary>
  onSelectConversation: (conversationId: string) => void | Promise<void>
  conversationActions: ConversationActions
  onTogglePinned: (conversationId: string) => void | Promise<void>
  projects: readonly ChatProject[] | undefined
  /** 当前对话所属的项目 */
  currentProjectId: string | undefined
  onOpenProject: (project: ChatProject) => void
  /** 不传项目表示新建 */
  onOpenProjectSettings: (project?: ChatProject) => void
  onDeleteProject: (project: ChatProject) => void
  /** 拖动对话后写下它的新位置（所属项目、是否置顶、排序） */
  onPlaceConversation: (conversationId: string, placement: ConversationPlacement) => unknown
  handleRef: React.MutableRefObject<ChatSidebarHandle | null>
}

/**
 * 对话的左侧边栏：标题、新对话、对话历史。
 *
 * 三种形态由 `useChatSidebarLayout` 按对话外壳宽度决定：宽时常驻一列（可收成
 * 窄轨），窄时隐藏、以抽屉盖在对话上。抽屉关着时组件仍然挂载，只是移出视野并
 * 设为 inert，搜索词、展开的分组等状态在开合之间保留。
 */
/**
 * 把对话分成进行中的和其余的。对话开始运行、运行完时换到另一组，换的过程带
 * 动画；所以列在「进行中」里的是上一次换完的样子，比运行状态晚一拍。
 */
function useRunningChats(
  chatList: ConversationEntry[],
  runSummaries: Map<string, AgentConversationRunSummary>,
  scrollElement: HTMLElement | null,
) {
  const active = chatList.filter((chat) => runSummaries.get(chat.id)?.isActive).map((chat) => chat.id)
  const activeKey = active.join(' ')
  const [shownKey, setShownKey] = useState(activeKey)
  useEffect(() => {
    if (activeKey === shownKey) return
    const [before, after] = [shownKey.split(' '), activeKey.split(' ')]
    const moved = after.find((id) => !before.includes(id)) ?? before.find((id) => !after.includes(id)) ?? ''
    // 不在 effect 里：animateListChange 要当场提交
    const frame = requestAnimationFrame(() => animateListChange(scrollElement, moved, () => setShownKey(activeKey)))
    return () => cancelAnimationFrame(frame)
  }, [activeKey, scrollElement, shownKey])
  return useMemo(() => {
    const runningIds: ReadonlySet<string> = new Set(shownKey.split(' '))
    return {
      runningIds,
      runningChats: chatList.filter((chat) => runningIds.has(chat.id)),
      restingChats: chatList.filter((chat) => !runningIds.has(chat.id)),
    }
  }, [chatList, shownKey])
}

export function ChatSidebar({
  layout,
  drawerOpen,
  onCloseDrawer,
  onToggle,
  registerSidebar,
  resizeHandleProps,
  onNewChat,
  onNewChatWithAgent,
  cliRuntimeScope,
  chatList,
  currentConversationId,
  runSummariesByConversationId,
  onSelectConversation,
  conversationActions,
  onTogglePinned,
  projects,
  currentProjectId,
  onOpenProject,
  onOpenProjectSettings,
  onDeleteProject,
  onPlaceConversation,
  handleRef,
}: ChatSidebarProps) {
  const { t } = useLanguage()
  const app = useApp()
  const asideRef = useRef<HTMLElement | null>(null)
  const setAside = useCallback(
    (element: HTMLElement | null) => {
      asideRef.current = element
      registerSidebar(element)
    },
    [registerSidebar],
  )
  const actionsRef = useRef<HTMLDivElement>(null)
  // 对话的拖动排序挂在滚动区上，行和放下目标都在里面
  const [scrollElement, setScrollElement] = useState<HTMLElement | null>(null)
  const [expandedProjectIds, setExpandedProjectIds] = useState<ReadonlySet<string>>(
    () => new Set(currentProjectId ? [currentProjectId] : []),
  )
  const setProjectExpanded = useCallback((projectId: string, expanded: boolean) => {
    setExpandedProjectIds((current) => {
      if (current.has(projectId) === expanded) return current
      const next = new Set(current)
      if (expanded) next.add(projectId)
      else next.delete(projectId)
      return next
    })
  }, [])
  const { runningIds, runningChats, restingChats } = useRunningChats(chatList, runSummariesByConversationId, scrollElement)
  useSidebarConversationSort({
    app,
    scrollElement,
    chatList: restingChats,
    projects: projects ?? [],
    onPlace: onPlaceConversation,
    onExpandProject: (projectId) => setProjectExpanded(projectId, true),
    pinSlotLabel: t('sidebar.chatList.dropToPin', 'Drop here to pin'),
    pinTitleLabel: t('sidebar.chatList.groups.pinned', 'Pinned'),
  })
  // 会让对话换位置、离开列表的动作，列表的变化带动画
  const animatedActions: ConversationActions = {
    ...conversationActions,
    onMoveToProject: (conversationId, projectId) =>
      animateListChange(scrollElement, conversationId, () => conversationActions.onMoveToProject(conversationId, projectId)),
    onDeleteConversation: (conversationId) =>
      animateListChange(scrollElement, conversationId, () => conversationActions.onDeleteConversation(conversationId)),
  }
  const isDrawer = layout === 'drawer'
  const isRail = layout === 'rail'
  const isHidden = isDrawer && !drawerOpen

  // inert 没有进 React 18 的 props 类型，直接写 DOM 属性。关着的抽屉不可聚焦、
  // 不进 Tab 顺序，也不会被读屏读到。
  useEffect(() => {
    if (asideRef.current) asideRef.current.inert = isHidden
  }, [isHidden])

  // 抽屉打开期间 Esc 关抽屉。列表自己的 scope（焦点在列表里时）压在它上面，
  // 先处理改名取消、收起搜索，无事可做时同样回调到这里。
  useEffect(() => {
    if (!isDrawer || !drawerOpen) return
    const scope = new Scope()
    scope.register([], 'Escape', () => {
      onCloseDrawer()
      return false
    })
    app.keymap.pushScope(scope)
    return () => app.keymap.popScope(scope)
  }, [app, drawerOpen, isDrawer, onCloseDrawer])

  // 搜索：打开后搜索框接住焦点，打了字列表才变成结果
  const [searchOpen, setSearchOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [searchFocused, setSearchFocused] = useState(false)
  const searchInputRef = useRef<HTMLInputElement>(null)
  const searching = searchQuery.trim() !== ''
  /** 打字之前列表滚到了哪，退出搜索时回到那里 */
  const scrollBeforeSearchRef = useRef(0)

  const openSearch = () => {
    if (isRail || isHidden) onToggle()
    setSearchOpen(true)
    searchInputRef.current?.focus({ preventScroll: true })
    searchInputRef.current?.select()
  }
  const changeSearchQuery = (query: string) => {
    if (!searching && scrollElement) {
      scrollBeforeSearchRef.current = scrollElement.scrollTop
    }
    setSearchQuery(query)
  }
  const closeSearch = useCallback(() => {
    setSearchOpen(false)
    setSearchQuery('')
  }, [])
  /** Esc、✕ */
  const dismissSearch = () => {
    closeSearch()
    searchInputRef.current?.blur()
  }

  // 刚从窄轨展开、抽屉刚打开时，openSearch 那一刻搜索框还不在或不可聚焦
  useEffect(() => {
    if (searchOpen) searchInputRef.current?.focus({ preventScroll: true })
  }, [searchOpen])
  useEffect(() => {
    if (isRail || isHidden) closeSearch()
  }, [closeSearch, isHidden, isRail])

  const wasSearchingRef = useRef(searching)
  useLayoutEffect(() => {
    if (wasSearchingRef.current === searching) return
    wasSearchingRef.current = searching
    if (!scrollElement) return
    if (!searching) scrollElement.scrollTo({ top: scrollBeforeSearchRef.current })
    if (actionsRef.current) {
      playSearchShift(scrollElement, actionsRef.current, searching)
    }
  }, [scrollElement, searching])
  // 换了搜索词，从第一条结果看起
  useLayoutEffect(() => {
    if (searching) scrollElement?.scrollTo({ top: 0 })
  }, [scrollElement, searchQuery, searching])

  handleRef.current = { openSearch }

  const closeIfDrawer = () => {
    if (isDrawer) onCloseDrawer()
  }

  const selectFromList = (conversationId: string) => {
    closeIfDrawer()
    if (conversationId === currentConversationId) return
    return onSelectConversation(conversationId)
  }

  const newChatLabel = t('chat.newChat', 'New chat')

  return (
    <>
      {isDrawer ? (
        <div
          className={`topos-agent-chat-sidebar-scrim${drawerOpen ? ' topos-agent-is-open' : ''}`}
          aria-hidden="true"
          onClick={onCloseDrawer}
        />
      ) : null}
      <aside
        ref={setAside}
        className={`topos-agent-chat-sidebar topos-agent-chat-sidebar--${layout}${drawerOpen ? ' topos-agent-is-open' : ''}`}
      >
        {/* 面板始终是常驻列那么宽，窄轨只露出它的左边一条 */}
        <div className="topos-agent-chat-sidebar-panel">
          <div className={`topos-agent-chat-sidebar-header${searchOpen ? ' topos-agent-is-searching' : ''}`}>
            <span className="topos-agent-chat-sidebar-title" {...{ [SIDEBAR_FADE_ATTRIBUTE]: 'title' }}>
              {t('sidebar.chatSidebar.title', 'YOLO Chat')}
            </span>
            {/* 窄轨里没有搜索：搜索的结果在展开的列表里，展开了再搜（「打开
                聊天历史」命令也是先展开） */}
            {isRail ? null : (
              <SidebarSearch
                open={searchOpen}
                query={searchQuery}
                inputRef={searchInputRef}
                onOpen={openSearch}
                onClose={dismissSearch}
                onQueryChange={changeSearchQuery}
                onFocusChange={setSearchFocused}
              />
            )}
            <button
              type="button"
              className="topos-agent-icon-button"
              aria-label={
                isRail
                  ? t('sidebar.chatSidebar.expand', 'Expand sidebar')
                  : isDrawer
                    ? t('sidebar.chatSidebar.close', 'Close sidebar')
                    : t('sidebar.chatSidebar.collapse', 'Collapse sidebar')
              }
              onClick={isDrawer ? onCloseDrawer : onToggle}
              {...{ [SIDEBAR_ITEM_ATTRIBUTE]: 'toggle' }}
            >
              <PanelLeft size={16} />
            </button>
          </div>
          <div ref={actionsRef} className={`topos-agent-chat-sidebar-actions${searching ? ' topos-agent-is-away' : ''}`}>
            <div className="topos-agent-chat-sidebar-new-chat">
              <button
                type="button"
                className="topos-agent-chat-sidebar-new-chat-main"
                aria-label={isRail ? newChatLabel : undefined}
                onClick={() => {
                  onNewChat()
                  closeIfDrawer()
                }}
              >
                <SquarePen size={16} />
                <span className="topos-agent-chat-sidebar-new-chat-label">{newChatLabel}</span>
              </button>
              <AgentPicker
                onPick={(ref) => {
                  onNewChatWithAgent(ref)
                  closeIfDrawer()
                }}
                cliRuntimeScope={cliRuntimeScope}
                triggerClassName="topos-agent-chat-sidebar-new-chat-menu"
                triggerLabel={t('chat.agentPicker.newChatWithAgent', 'New chat with an agent')}
                triggerContent={<ChevronDown size={14} />}
              />
            </div>
            <PinnedAgents
              cliRuntimeScope={cliRuntimeScope}
              compact={isRail}
              onStart={(ref) => {
                onNewChatWithAgent(ref)
                closeIfDrawer()
              }}
            />
            {isRail ? (
              <RailProjects
                projects={projects ?? []}
                chatList={chatList}
                runSummariesByConversationId={runSummariesByConversationId}
                onOpenProject={(project) => {
                  // 和项目行尾的新对话一样：接下来的新对话列在这个项目里，
                  // 展开侧边栏时看得见
                  setProjectExpanded(project.id, true)
                  onOpenProject(project)
                }}
              />
            ) : null}
          </div>
          <div
            ref={setScrollElement}
            className="topos-agent-chat-sidebar-scroll topos-agent-scrollbar-autohide"
            {...{ [SIDEBAR_FADE_ATTRIBUTE]: 'list' }}
          >
            {searching || runningChats.length === 0 ? null : (
              <ChatHistoryList
                running
                chatList={runningChats}
                projects={projects}
                onMoveToProject={animatedActions.onMoveToProject}
                currentConversationId={currentConversationId}
                runSummariesByConversationId={runSummariesByConversationId}
                onSelect={selectFromList}
                onDelete={animatedActions.onDeleteConversation}
                onUpdateTitle={conversationActions.onUpdateTitle}
                onExport={conversationActions.onExportConversation}
                onTogglePinned={onTogglePinned}
                onIdleEscape={isDrawer ? onCloseDrawer : undefined}
              />
            )}
            {searching ? null : (
              <SidebarProjects
                projects={projects ?? []}
                chatList={chatList}
                listedAbove={runningIds}
                currentConversationId={currentConversationId}
                currentProjectId={currentProjectId}
                expandedIds={expandedProjectIds}
                onSetExpanded={setProjectExpanded}
                runSummariesByConversationId={runSummariesByConversationId}
                onOpenProject={(project) => {
                  onOpenProject(project)
                  closeIfDrawer()
                }}
                onOpenProjectSettings={onOpenProjectSettings}
                onDeleteProject={onDeleteProject}
                onCreateProject={() => onOpenProjectSettings()}
                conversationActions={animatedActions}
                isRail={isRail}
                onSelectConversation={(conversationId) => void selectFromList(conversationId)}
              />
            )}
            {/* 置顶和其余对话两个列表的范围，见 useSidebarConversationSort */}
            <div {...{ [DROP_HISTORY_ATTRIBUTE]: '' }} hidden={runningChats.length > 0 && restingChats.length === 0}>
              <ChatHistoryList
                chatList={searching ? chatList : restingChats}
                projects={projects}
                onMoveToProject={animatedActions.onMoveToProject}
                sortable
                currentConversationId={currentConversationId}
                runSummariesByConversationId={runSummariesByConversationId}
                onSelect={selectFromList}
                onDelete={animatedActions.onDeleteConversation}
                onUpdateTitle={conversationActions.onUpdateTitle}
                onExport={conversationActions.onExportConversation}
                onTogglePinned={(conversationId) => animateListChange(scrollElement, conversationId, () => onTogglePinned(conversationId))}
                onIdleEscape={isDrawer ? onCloseDrawer : undefined}
                search={
                  searchOpen
                    ? {
                        query: searchQuery,
                        focused: searchFocused,
                        inputRef: searchInputRef,
                        close: dismissSearch,
                      }
                    : null
                }
              />
            </div>
          </div>
        </div>
        {layout === 'column' || (isDrawer && !Platform.isMobile) ? (
          <div className="topos-agent-chat-sidebar-resize-handle" role="separator" aria-orientation="vertical" {...resizeHandleProps} />
        ) : null}
      </aside>
    </>
  )
}
