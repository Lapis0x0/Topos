import { createPortal } from 'react-dom'
import { ChevronDown, MoreHorizontal, PanelLeft, Plus } from '../../platform/icons.tsx'

import { useLanguage } from '../../contexts/language-context.tsx'
import type { CliRuntimeScope } from '../../core/cli-runtime/index.ts'
import type { ChatProject } from '../../types/project.types.ts'
import { ObsidianIcon } from '../common/ObsidianIcon.tsx'

import { AgentPicker, useAgentDisplay } from './agent-picker/AgentPicker.tsx'
import type { AgentRef } from './agent-picker/agentRef.ts'
import ContextUsagePopover, { type ChatContextUsage } from './ContextUsagePopover.tsx'
import { PROJECT_ICONS, projectColorStyle } from './projects/projectAppearance.ts'
import { TitleEditor } from './TitleEditor.tsx'

export type ChatHeaderProps = {
  isSidebarPlacement: boolean
  /** 页面自己的标题栏里的两个位置；没有标题栏时自己画一条 */
  pageHeader: { title: HTMLElement; actions: HTMLElement } | null
  /** 当前对话正在和谁对话 */
  currentAgent: AgentRef
  /** 在头部换 Agent：切换当前对话的 Agent，不开新对话 */
  onSwitchAgent: (ref: AgentRef) => void
  cliRuntimeScope: CliRuntimeScope
  /** 当前对话实际使用的模型名，跟在 Agent 名后面；未知时不显示 */
  modelLabel: string | null
  /** 项目主页把 Agent 选择器放在输入框右上角，顶部栏就不再放 */
  showAgentSwitcher: boolean
  /** 对话标题；还没落盘的新对话是「新对话」 */
  title: string
  /** 已落盘的对话才能改名：点标题进入原地编辑 */
  canRename: boolean
  /** 编辑态由 Chat 持有，面板菜单的「重命名」也能把标题切进编辑 */
  renaming: boolean
  onRenamingChange: (renaming: boolean) => void
  onRename: (title: string) => Promise<void>
  /** 对话所属项目，面包屑据此多出「项目 /」一段，点它回项目主页 */
  project: ChatProject | null
  onOpenProject: (project: ChatProject) => void
  /** ⋯：弹出和标签页右键同一份的对话菜单；不传就不显示 */
  onOpenMenu?: (anchor: HTMLElement) => void
  contextUsage: ChatContextUsage | undefined
  handleNewChat: () => void
  /**
   * 侧边栏处于抽屉形态时，头部最左侧给一个开抽屉的按钮；常驻列和窄轨各自
   * 带展开 / 收起按钮，不需要它。
   */
  onOpenSidebar?: () => void
}

/**
 * 对话页的顶部栏：左边是面包屑（所属项目 / 对话标题），右边是正在对话的
 * Agent、上下文占用、新对话和 ⋯。布局见 chat/topbar.css。
 */
export function ChatHeader({
  isSidebarPlacement,
  pageHeader,
  currentAgent,
  onSwitchAgent,
  cliRuntimeScope,
  modelLabel,
  showAgentSwitcher,
  title,
  canRename,
  renaming,
  onRenamingChange,
  onRename,
  project,
  onOpenProject,
  onOpenMenu,
  contextUsage,
  handleNewChat,
  onOpenSidebar,
}: ChatHeaderProps) {
  const { t } = useLanguage()

  const crumb = (
    <>
      {onOpenSidebar ? (
        <button
          type="button"
          className="topos-agent-icon-button topos-agent-chat-topbar-icon"
          aria-label={t('sidebar.chatSidebar.open', 'Open sidebar')}
          onClick={onOpenSidebar}
        >
          <PanelLeft size={16} />
        </button>
      ) : null}
      <div className="topos-agent-chat-topbar-crumb">
        {project ? (
          <>
            <button
              type="button"
              className="topos-agent-chat-topbar-project"
              style={projectColorStyle(project.color)}
              onClick={() => onOpenProject(project)}
            >
              <span className="topos-agent-chat-topbar-project-icon">
                <ObsidianIcon name={project.icon ?? PROJECT_ICONS[0]} />
              </span>
              <span className="topos-agent-chat-topbar-project-name">{project.name}</span>
            </button>
            <span className="topos-agent-chat-topbar-sep" aria-hidden="true">
              /
            </span>
          </>
        ) : null}
        {renaming && canRename ? (
          <TitleEditor
            title={title}
            className="topos-agent-chat-topbar-title-input"
            ariaLabel={t('chat.paneTitle.editingAriaLabel', 'Editing conversation title')}
            onDone={(nextTitle) => {
              onRenamingChange(false)
              if (nextTitle) void onRename(nextTitle)
            }}
          />
        ) : canRename ? (
          <button type="button" className="topos-agent-chat-topbar-title topos-agent-is-editable" onClick={() => onRenamingChange(true)}>
            {title}
          </button>
        ) : (
          <span className="topos-agent-chat-topbar-title">{title}</span>
        )}
      </div>
    </>
  )

  const actions = (
    <>
      {showAgentSwitcher ? (
        <AgentSwitcher
          currentAgent={currentAgent}
          onSwitchAgent={onSwitchAgent}
          cliRuntimeScope={cliRuntimeScope}
          modelLabel={modelLabel}
          className="topos-agent-chat-topbar-agent"
        />
      ) : null}
      {contextUsage ? (
        <ContextUsagePopover
          promptTokens={contextUsage.promptTokens}
          maxContextTokens={contextUsage.maxContextTokens}
          cacheHitRate={contextUsage.cacheHitRate}
          label={contextUsage.label}
          categories={contextUsage.categories}
        />
      ) : null}
      <button
        type="button"
        className="topos-agent-icon-button topos-agent-chat-topbar-icon"
        aria-label={t('chat.newChat', 'New chat')}
        onClick={() => handleNewChat()}
      >
        <Plus size={16} />
      </button>
      {onOpenMenu ? (
        <button
          type="button"
          className="topos-agent-icon-button topos-agent-chat-topbar-icon"
          aria-label={t('chat.projects.more', 'More')}
          onClick={(event) => onOpenMenu(event.currentTarget)}
        >
          <MoreHorizontal size={16} />
        </button>
      ) : null}
    </>
  )

  if (pageHeader) {
    return (
      <>
        {createPortal(<div className="topos-agent-view-header-title-slot">{crumb}</div>, pageHeader.title)}
        {createPortal(<div className="topos-agent-view-header-actions-slot">{actions}</div>, pageHeader.actions)}
      </>
    )
  }

  return (
    <div className={`topos-agent-chat-topbar${isSidebarPlacement ? ' topos-agent-chat-topbar--compact' : ''}`}>
      {crumb}
      {actions}
    </div>
  )
}

/**
 * 当前对话的 Agent，点开换一个（换的是当前对话的 Agent，不开新对话）。按钮里是
 * 头像、名字，给了模型时再跟上「· 模型」。外形由 className 决定：
 * 顶部栏是带边框的胶囊，项目主页输入框右上角是无边框的一行字。
 */
export function AgentSwitcher({
  currentAgent,
  onSwitchAgent,
  cliRuntimeScope,
  modelLabel,
  className,
  align,
}: {
  currentAgent: AgentRef
  onSwitchAgent: (ref: AgentRef) => void
  cliRuntimeScope: CliRuntimeScope
  /** 不传就只显示名字 */
  modelLabel?: string | null
  className: string
  align?: 'start' | 'end'
}) {
  const agentDisplay = useAgentDisplay(currentAgent, cliRuntimeScope)
  return (
    <AgentPicker
      current={currentAgent}
      onPick={onSwitchAgent}
      cliRuntimeScope={cliRuntimeScope}
      triggerClassName={className}
      align={align}
      triggerContent={
        <>
          <span className="topos-agent-agent-switcher-avatar">{agentDisplay.icon}</span>
          <span className="topos-agent-agent-switcher-name">{agentDisplay.name}</span>
          {modelLabel !== undefined ? (
            <span className="topos-agent-agent-switcher-meta">{modelLabel ? ` · ${modelLabel}` : ''}</span>
          ) : null}
          <ChevronDown size={12} className="topos-agent-agent-switcher-chevron" />
        </>
      }
    />
  )
}
