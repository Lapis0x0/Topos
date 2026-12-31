import { Ban, Bot, ChevronDown, FileText, Folder, Globe } from '../../../platform/icons.tsx'
import type { App } from '../../../platform/app.ts'
import { useMemo, useState } from 'react'
import { v4 as uuidv4 } from 'uuid'

import { useApp } from '../../../contexts/app-context.tsx'
import { type Translate, useLanguage } from '../../../contexts/language-context.tsx'
import { useSettings } from '../../../contexts/settings-context.tsx'
import type { CliRuntimeScope } from '../../../core/cli-runtime/index.ts'
import { resolveProjectInstructionFilePaths, resolveProjectInstructionTarget } from '../../../core/project-instructions.ts'
import type { ChatProject } from '../../../types/project.types.ts'
import { openScopeEditor } from '../../scope/ScopeEditor.tsx'
import { estimateFiles, rulesFromWorkspaceScope, workspaceScopeFromRules } from '../../scope/scopeRules.ts'
import { AgentPicker, useAgentDisplay } from '../agent-picker/AgentPicker.tsx'
import { parseAgentRef, serializeAgentRef } from '../agent-picker/agentRef.ts'

import { PROJECT_ICONS, normalizeProjectColor, projectColorStyle, resolveProjectColor } from './projectAppearance.ts'
import { ProjectAppearancePicker } from './ProjectAppearancePicker.tsx'

type ProjectFormProps = {
  /** 编辑时传入；新建时不传 */
  project?: ChatProject
  cliRuntimeScope: CliRuntimeScope
  onSaved: (project: ChatProject) => void
  onDelete?: (project: ChatProject) => void
  onClose: () => void
}

/**
 * 工作区里实际存在的 AGENTS.md / CLAUDE.md。Topos 不会自己去建，只在用户点
 * 「新建」时建（见 InstructionsField）。
 */
export function useExistingInstructionFiles(app: App, scope: ChatProject['workspaceScope']): string[] {
  return useMemo(
    () => resolveProjectInstructionFilePaths(app, scope).filter((path) => app.vault.getFileByPath(path) !== null),
    [app, scope],
  )
}

/**
 * 项目指令：工作区里已有的 AGENTS.md / CLAUDE.md，没有时给出新建的入口，让
 * 用户知道项目可以有指令。新建的位置见 resolveProjectInstructionTarget；
 * 工作区是整个库时没有项目自己的文件夹，库根目录的 AGENTS.md 是所有项目
 * 共用的，不在这里建。
 */
function InstructionsField({
  workspaceScope,
  canCreate,
  onCreate,
  onOpened,
}: {
  workspaceScope: ChatProject['workspaceScope']
  /** 表单能保存时才能新建：新建先保存项目 */
  canCreate: boolean
  onCreate: (path: string) => void
  onOpened: () => void
}) {
  const { t } = useLanguage()
  const app = useApp()
  const files = useExistingInstructionFiles(app, workspaceScope)
  const target = resolveProjectInstructionTarget(app, workspaceScope)

  return (
    <div className="topos-agent-project-form-field">
      <span className="topos-agent-project-form-label">{t('chat.projects.instructions', 'Project instructions')}</span>
      {files.map((path) => (
        <div key={path} className="topos-agent-project-card topos-agent-project-card-row">
          <FileText size={15} className="topos-agent-project-card-row-icon" />
          <span className="topos-agent-project-card-row-main topos-agent-is-stacked">
            <span className="topos-agent-project-card-path">{path}</span>
            <span className="topos-agent-project-card-row-meta">
              {t('chat.projects.instructionsExists', 'Exists · every conversation in this project reads it, with ![[note]] embeds in full')}
            </span>
          </span>
          <button
            type="button"
            className="topos-agent-project-card-button"
            onClick={() => {
              app.workspace.openFile(path, { newTab: true })
              onOpened()
            }}
          >
            {t('chat.projects.open', 'Open')}
          </button>
        </div>
      ))}
      {files.length === 0 ? (
        <div className="topos-agent-project-card topos-agent-project-card-row">
          <FileText size={15} className="topos-agent-project-card-row-icon" />
          <span className="topos-agent-project-card-row-main topos-agent-is-stacked">
            <span>{t('chat.projects.instructionsEmpty', 'No project instructions yet')}</span>
            <span className="topos-agent-project-card-row-meta">
              {target
                ? t('chat.projects.instructionsCreateAt', 'Creates {path}').replace('{path}', target)
                : t(
                    'chat.projects.instructionsNeedFolder',
                    'Pick a folder for the workspace first — project instructions live in its AGENTS.md',
                  )}
            </span>
          </span>
          {target ? (
            <button type="button" className="topos-agent-project-card-button" disabled={!canCreate} onClick={() => onCreate(target)}>
              {t('chat.projects.instructionsCreate', 'Create')}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

/**
 * 工作区卡片：列出包含 / 排除的路径和可访问文件数，「编辑范围」打开
 * 范围编辑器。项目的工作区总是生效，没有开关。
 */
function WorkspaceCard({
  value,
  color,
  onChange,
}: {
  value: ChatProject['workspaceScope']
  color: string
  onChange: (value: ChatProject['workspaceScope']) => void
}) {
  const { t } = useLanguage()
  const app = useApp()
  const rules = useMemo(() => rulesFromWorkspaceScope(value), [value])
  const candidateFiles = useMemo(() => app.vault.getFiles().map((file) => file.path), [app])
  const estimate = useMemo(() => estimateFiles(candidateFiles, rules), [candidateFiles, rules])
  const openEditor = () => {
    openScopeEditor(app, {
      rules,
      onSave: (nextRules) =>
        onChange({
          enabled: true,
          ...workspaceScopeFromRules(nextRules),
        }),
    })
  }

  return (
    <div className="topos-agent-project-card">
      {value.include.length === 0 ? (
        <div className="topos-agent-project-card-row">
          <Globe size={15} className="topos-agent-project-card-row-icon" />
          <span className="topos-agent-project-card-row-main">{t('chat.projects.wholeVault', 'Whole vault')}</span>
        </div>
      ) : null}
      {value.include.map((path) => (
        <div key={`include:${path}`} className="topos-agent-project-card-row">
          <Folder size={15} className="topos-agent-project-card-row-icon" style={{ color }} />
          <span className="topos-agent-project-card-row-main">{path}</span>
        </div>
      ))}
      {value.exclude.map((path) => (
        <div key={`exclude:${path}`} className="topos-agent-project-card-row">
          <Ban size={15} className="topos-agent-project-card-row-icon" />
          <span className="topos-agent-project-card-row-main">{path}</span>
          <span className="topos-agent-project-card-row-meta">{t('chat.projects.excluded', 'Excluded')}</span>
        </div>
      ))}
      <div className="topos-agent-project-card-footer">
        <span>
          {t('chat.projects.accessibleFiles', '{matched} / {total} files accessible')
            .replace('{matched}', estimate.matched.toLocaleString())
            .replace('{total}', estimate.total.toLocaleString())}
        </span>
        <button type="button" className="topos-agent-project-card-button" onClick={openEditor}>
          {t('settings.scope.editRange', 'Edit range')}
        </button>
      </div>
    </div>
  )
}

function DefaultAgentField({
  value,
  cliRuntimeScope,
  onChange,
}: {
  value: string | undefined
  cliRuntimeScope: CliRuntimeScope
  onChange: (value: string | undefined) => void
}) {
  const { t } = useLanguage()
  const ref = value ? parseAgentRef(value) : null
  const display = useAgentDisplay(ref ?? { kind: 'cli', runtimeId: 'claude-code' }, cliRuntimeScope)
  return (
    <AgentPicker
      current={ref ?? undefined}
      onPick={(picked) => onChange(serializeAgentRef(picked))}
      cliRuntimeScope={cliRuntimeScope}
      triggerClassName="topos-agent-project-agent-trigger"
      triggerContent={
        <>
          <span className="topos-agent-project-agent-avatar">{ref ? display.icon : <Bot size={14} />}</span>
          <span className="topos-agent-project-agent-name">
            {ref ? display.name : t('chat.projects.followCurrentAgent', 'Current agent')}
          </span>
          {ref ? null : <span className="topos-agent-project-agent-source">{t('chat.projects.noDefaultAgent', 'Not set')}</span>}
          <ChevronDown size={13} className="topos-agent-project-agent-chevron" />
        </>
      }
    />
  )
}

/** 删除项目前确认一次。项目设定弹窗和侧边栏项目的 ⋯ 菜单共用 */
export function confirmDeleteProject(app: App, t: (keyPath: string, fallback?: string) => string, onConfirm: () => void) {
  void app
    .confirm({
      title: t('chat.projects.deleteTitle', 'Delete project'),
      message: t('chat.projects.deleteMessage', 'Its conversations are kept and move back to Recent.'),
      ctaText: t('common.delete', 'Delete'),
    })
    .then((confirmed) => {
      if (confirmed) onConfirm()
    })
}

function ProjectForm({ project, cliRuntimeScope, onSaved, onDelete, onClose }: ProjectFormProps) {
  const { t } = useLanguage()
  const { updateSettings } = useSettings()
  const app = useApp()
  const [name, setName] = useState(project?.name ?? '')
  const [icon, setIcon] = useState(project?.icon ?? PROJECT_ICONS[0])
  const [color, setColor] = useState(normalizeProjectColor(project?.color))
  const [workspaceScope, setWorkspaceScope] = useState<ChatProject['workspaceScope']>(
    project?.workspaceScope ?? { enabled: true, include: [], exclude: [] },
  )
  const [defaultAgent, setDefaultAgent] = useState(project?.defaultAgent)
  const trimmedName = name.trim()

  /** 保存并关闭弹窗；返回是否保存成功 */
  const save = async (): Promise<boolean> => {
    if (!trimmedName) return false
    const now = Date.now()
    const next: ChatProject = {
      id: project?.id ?? uuidv4(),
      name: trimmedName,
      icon,
      color,
      workspaceScope,
      defaultAgent,
      createdAt: project?.createdAt ?? now,
      updatedAt: now,
    }
    try {
      await updateSettings((settings) => {
        const projects = settings.projects ?? []
        return {
          ...settings,
          projects: project ? projects.map((item) => (item.id === project.id ? next : item)) : [...projects, next],
        }
      })
    } catch (error: unknown) {
      console.error('Failed to save project', error)
      return false
    }
    onSaved(next)
    onClose()
    return true
  }

  /**
   * 新建项目指令：等于先点了「保存」，再建一个空的 AGENTS.md 在新标签页
   * 打开。先保存，文件建在的工作区和项目里存下的一致
   */
  const createInstructions = async (path: string) => {
    if (!(await save())) return
    try {
      if (!app.vault.getFileByPath(path)) await app.vault.create(path, '')
      app.workspace.openFile(path, { newTab: true })
    } catch (error: unknown) {
      console.error('Failed to create project instructions', error)
    }
  }

  return (
    <div className="topos-agent-project-form" style={projectColorStyle(color)}>
      <div className="topos-agent-project-form-name-row">
        <ProjectAppearancePicker icon={icon} color={color} onIconChange={setIcon} onColorChange={setColor} />
        <input
          type="text"
          className="topos-agent-project-form-name"
          value={name}
          autoFocus
          aria-label={t('chat.projects.name', 'Name')}
          placeholder={t('chat.projects.namePlaceholder', 'e.g. Thesis')}
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') void save()
          }}
        />
      </div>

      <div className="topos-agent-project-form-field">
        <span className="topos-agent-project-form-label">{t('chat.projects.workspace', 'Workspace')}</span>
        <WorkspaceCard value={workspaceScope} color={resolveProjectColor(color)} onChange={setWorkspaceScope} />
      </div>

      <div className="topos-agent-project-form-field">
        <div className="topos-agent-project-form-label-row">
          <span className="topos-agent-project-form-label">{t('chat.projects.defaultAgent', 'Default agent')}</span>
          {defaultAgent ? (
            <button type="button" className="topos-agent-project-form-link" onClick={() => setDefaultAgent(undefined)}>
              {t('chat.projects.clearDefaultAgent', 'Use the current agent')}
            </button>
          ) : null}
        </div>
        <DefaultAgentField value={defaultAgent} cliRuntimeScope={cliRuntimeScope} onChange={setDefaultAgent} />
      </div>

      <InstructionsField
        workspaceScope={workspaceScope}
        canCreate={trimmedName !== ''}
        onCreate={(path) => void createInstructions(path)}
        onOpened={onClose}
      />

      <div className="topos-agent-project-form-actions">
        {project && onDelete ? (
          <button
            type="button"
            className="topos-agent-button topos-agent-is-danger"
            onClick={() => {
              confirmDeleteProject(app, t, () => {
                onDelete(project)
                onClose()
              })
            }}
          >
            {t('common.delete', 'Delete')}
          </button>
        ) : null}
        <div className="topos-agent-project-form-actions-spacer" />
        <button type="button" className="topos-agent-button" onClick={onClose}>
          {t('common.cancel', 'Cancel')}
        </button>
        <button type="button" className="topos-agent-button topos-agent-is-primary" disabled={!trimmedName} onClick={() => void save()}>
          {project ? t('common.save', 'Save') : t('chat.projects.create', 'Create project')}
        </button>
      </div>
    </div>
  )
}

/** 新建 / 编辑项目的弹窗。 */
export function openProjectSettings(app: App, t: Translate, options: Omit<ProjectFormProps, 'onClose'>): void {
  app.modals.show({
    title: options.project ? t('chat.projects.editTitle', 'Project settings') : t('chat.projects.newTitle', 'New project'),
    className: 'topos-agent-project-modal',
    render: (close) => <ProjectForm {...options} onClose={close} />,
  })
}
