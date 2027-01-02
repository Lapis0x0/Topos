import { Ban, Ellipsis, Folder, Globe, Settings2 } from '../../../platform/icons.tsx'
import type { App } from '../../../platform/app.ts'
import { type ReactNode, useEffect, useMemo, useState } from 'react'

import { useApp } from '../../../contexts/app-context.tsx'
import { useLanguage } from '../../../contexts/language-context.tsx'
import { useSettings } from '../../../contexts/settings-context.tsx'
import type { AgentConversationRunSummary } from '../../../core/agent/run-summary.ts'
import type { ConversationEntry } from '../../../core/conversations/types.ts'
import type { ChatProject } from '../../../types/project.types.ts'
import { ObsidianIcon } from '../../common/ObsidianIcon.tsx'
import { openScopeEditor } from '../../scope/ScopeEditor.tsx'
import { estimateFiles, rulesFromWorkspaceScope, workspaceScopeFromRules } from '../../scope/scopeRules.ts'
import type { ConversationActions } from '../useConversationMenu.tsx'

import { PROJECT_ICONS, projectColorStyle } from './projectAppearance.ts'
import { ProjectConversations } from './ProjectConversations.tsx'
import { useExistingInstructionFiles } from './ProjectSettingsModal.tsx'

/** 项目指令预览只取开头几行，右栏卡片里放不下更多 */
const INSTRUCTION_PREVIEW_LINES = 8

type ProjectHomeData = {
  project: ChatProject
  /** 该项目的对话，按用户排的顺序 */
  conversations: readonly ConversationEntry[]
  runSummariesByConversationId: Map<string, AgentConversationRunSummary>
  onSelectConversation: (conversationId: string) => void
  projects: readonly ChatProject[]
  conversationActions: ConversationActions
  onOpenSettings: () => void
}

function useRelativeTime() {
  const { t, language } = useLanguage()
  return useMemo(() => {
    const relative = new Intl.RelativeTimeFormat(language, { numeric: 'auto' })
    return (timestamp: number): string => {
      const now = Date.now()
      const minutes = Math.round((now - timestamp) / 60_000)
      if (minutes < 1) return t('chat.projects.justNow', 'just now')
      if (minutes < 60) return relative.format(-minutes, 'minute')
      const hours = Math.round(minutes / 60)
      const startOfToday = new Date(now).setHours(0, 0, 0, 0)
      if (timestamp >= startOfToday) return relative.format(-hours, 'hour')
      const days = Math.ceil((startOfToday - timestamp) / 86_400_000)
      if (days <= 1) return relative.format(-1, 'day')
      const date = new Date(timestamp)
      if (days < 7) {
        return date.toLocaleDateString(language, { weekday: 'short' })
      }
      return date.toLocaleDateString(language, {
        month: 'numeric',
        day: 'numeric',
      })
    }
  }, [language, t])
}

/** 读一个 vault 文件的文本，文件被改动时跟着刷新；不存在时为 null */
function useVaultFileText(app: App, path: string | null): string | null {
  const [text, setText] = useState<string | null>(null)
  useEffect(() => {
    if (!path) {
      setText(null)
      return
    }
    let cancelled = false
    const load = () => {
      const file = app.vault.getFileByPath(path)
      if (!file) {
        setText(null)
        return
      }
      void app.vault.read(file).then((content) => {
        if (!cancelled) setText(content)
      })
    }
    load()
    const stop = app.vault.onChange((paths) => {
      if (paths.includes(path)) load()
    })
    return () => {
      cancelled = true
      stop()
    }
  }, [app, path])
  return text
}

/**
 * 项目主页的页头：项目图标、名称、对话概况，以及项目设定入口。作为项目里新
 * 对话的空状态，位于输入框上方。`agentSwitcher` 放在页头最后一行的右端，正好
 * 落在输入框右上角：在这里选这次和谁对话。
 */
export function ProjectHomeHeader({
  project,
  conversations,
  runSummariesByConversationId,
  onOpenSettings,
  agentSwitcher,
}: Omit<ProjectHomeData, 'onSelectConversation' | 'projects' | 'conversationActions'> & {
  agentSwitcher?: ReactNode
}) {
  const { t } = useLanguage()
  const app = useApp()
  const runningCount = conversations.filter((chat) => runSummariesByConversationId.get(chat.id)?.isActive).length
  const facts = [
    t('chat.projects.conversationCount', '{count} conversations').replace('{count}', String(conversations.length)),
    runningCount > 0 ? t('chat.projects.runningCount', '{count} running').replace('{count}', String(runningCount)) : null,
  ].filter((fact): fact is string => fact !== null)

  return (
    <div className="topos-agent-project-home-header" style={projectColorStyle(project.color)}>
      <span className="topos-agent-project-home-icon">
        <ObsidianIcon name={project.icon ?? PROJECT_ICONS[0]} />
      </span>
      <div className="topos-agent-project-home-heading">
        <h1 className="topos-agent-project-home-title">{project.name}</h1>
        <div className="topos-agent-project-home-facts">
          {facts.map((fact, index) => (
            <span key={fact}>
              {index > 0 ? <span className="topos-agent-project-home-facts-separator">·</span> : null}
              {fact}
            </span>
          ))}
        </div>
      </div>
      <div className="topos-agent-project-home-actions">
        <button type="button" className="topos-agent-project-home-button" onClick={onOpenSettings}>
          <Settings2 size={14} />
          <span>{t('chat.projects.editTitle', 'Project settings')}</span>
        </button>
        <button
          type="button"
          className="topos-agent-project-home-button topos-agent-is-icon"
          aria-label={t('chat.projects.more', 'More')}
          onClick={(event) => {
            app.showMenu(
              [
                {
                  title: t('chat.projects.editTitle', 'Project settings'),
                  icon: 'settings-2',
                  onClick: onOpenSettings,
                },
              ],
              event.currentTarget,
            )
          }}
        >
          <Ellipsis size={14} />
        </button>
      </div>
      {agentSwitcher ? <div className="topos-agent-project-home-agent-row">{agentSwitcher}</div> : null}
    </div>
  )
}

function WorkspaceCard({ project }: { project: ChatProject }) {
  const { t } = useLanguage()
  const app = useApp()
  const { updateSettings } = useSettings()
  const rules = useMemo(() => rulesFromWorkspaceScope(project.workspaceScope), [project.workspaceScope])
  const candidateFiles = useMemo(() => app.vault.getFiles().map((file) => file.path), [app])
  const estimate = useMemo(() => estimateFiles(candidateFiles, rules), [candidateFiles, rules])
  const { include, exclude } = project.workspaceScope

  const editRange = () => {
    openScopeEditor(app, {
      rules,
      onSave: (nextRules) => {
        void updateSettings((settings) => ({
          ...settings,
          projects: (settings.projects ?? []).map((item) =>
            item.id === project.id
              ? {
                  ...item,
                  workspaceScope: {
                    enabled: true,
                    ...workspaceScopeFromRules(nextRules),
                  },
                  updatedAt: Date.now(),
                }
              : item,
          ),
        })).catch((error: unknown) => {
          console.error('Failed to update project workspace', error)
        })
      },
    })
  }

  return (
    <div className="topos-agent-project-home-card">
      <div className="topos-agent-project-home-card-head">
        <span>{t('chat.projects.workspace', 'Workspace')}</span>
        <button type="button" onClick={editRange}>
          {t('settings.scope.editRange', 'Edit range')}
        </button>
      </div>
      <div className="topos-agent-project-home-card-list">
        {include.length === 0 ? (
          <span className="topos-agent-project-home-card-item">
            <Globe size={13} />
            <span>{t('chat.projects.wholeVault', 'Whole vault')}</span>
          </span>
        ) : null}
        {include.map((path) => (
          <span key={`include:${path}`} className="topos-agent-project-home-card-item">
            <Folder size={13} className="topos-agent-project-home-card-folder" />
            <span>{path}</span>
          </span>
        ))}
        {exclude.map((path) => (
          <span key={`exclude:${path}`} className="topos-agent-project-home-card-item topos-agent-is-muted">
            <Ban size={13} />
            <span>{path}</span>
          </span>
        ))}
      </div>
      <span className="topos-agent-project-home-card-note">
        {t('chat.projects.accessibleFiles', '{matched} / {total} files accessible')
          .replace('{matched}', estimate.matched.toLocaleString())
          .replace('{total}', estimate.total.toLocaleString())}
      </span>
    </div>
  )
}

function InstructionsCard({ project }: { project: ChatProject }) {
  const { t } = useLanguage()
  const app = useApp()
  const files = useExistingInstructionFiles(app, project.workspaceScope)
  // 根目录以下的那份最贴近项目；没有就用根目录的
  const path = files.find((file) => file.includes('/')) ?? files[0] ?? null
  const text = useVaultFileText(app, path)
  if (!path) return null
  const previewLines = (text ?? '')
    .split('\n')
    .map((line) => line.trimEnd())
    .filter((line) => line.trim().length > 0)
    .slice(0, INSTRUCTION_PREVIEW_LINES)

  return (
    <div className="topos-agent-project-home-card">
      <div className="topos-agent-project-home-card-head">
        <span>{t('chat.projects.instructions', 'Project instructions')}</span>
        <button type="button" onClick={() => app.workspace.openFile(path, { newTab: true })}>
          {t('chat.projects.open', 'Open')}
        </button>
      </div>
      <span className="topos-agent-project-home-card-path">{path}</span>
      {previewLines.length > 0 ? (
        <div className="topos-agent-project-home-card-preview">
          {previewLines.map((line, index) => (
            <div key={index} className={line.startsWith('#') ? 'topos-agent-is-heading' : undefined}>
              {line.replace(/^#+\s*/, '').replace(/^\s*[-*]\s+/, '· ')}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  )
}

/**
 * 项目主页的主体：对话列表与右栏（工作区、项目指令）。宽屏时在
 * 输入框下方，窄屏时接在页头下面、输入框上方，单栏排列。
 */
export function ProjectHomeBody({
  project,
  conversations,
  runSummariesByConversationId,
  onSelectConversation,
  projects,
  conversationActions,
}: Omit<ProjectHomeData, 'onOpenSettings'>) {
  const formatTime = useRelativeTime()
  return (
    <div className="topos-agent-project-home-body" style={projectColorStyle(project.color)}>
      <ProjectConversations
        key={project.id}
        project={project}
        conversations={conversations}
        runSummariesByConversationId={runSummariesByConversationId}
        formatTime={formatTime}
        onOpen={onSelectConversation}
        projects={projects}
        conversationActions={conversationActions}
      />
      <aside className="topos-agent-project-home-aside">
        <WorkspaceCard project={project} />
        <InstructionsCard project={project} />
      </aside>
    </div>
  )
}
