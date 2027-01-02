import { Check, CheckSquare, Download, FolderInput, FolderOutput, Pencil, Pin, Trash2 } from '../../platform/icons.tsx'

import { useLanguage } from '../../contexts/language-context.tsx'
import type { ConversationEntry } from '../../core/conversations/types.ts'
import type { ChatProject } from '../../types/project.types.ts'
import { ObsidianIcon } from '../common/ObsidianIcon.tsx'

import { ContextMenu, type ContextMenuAnchor, type ContextMenuCloseReason, ContextMenuItem, ContextSubmenu } from './ContextMenu.tsx'
import { PROJECT_ICONS } from './projects/projectAppearance.ts'

/** 「移到项目」里的项：所有项目（勾选当前所在的），在项目里时多一项「移出项目」 */
export function ProjectMenuItems({
  projects,
  currentProjectId,
  onPick,
}: {
  projects: readonly ChatProject[]
  currentProjectId: string | undefined
  /** null 表示移出项目 */
  onPick: (projectId: string | null) => void
}) {
  const { t } = useLanguage()
  return (
    <>
      {projects.map((project) => (
        <ContextMenuItem
          key={project.id}
          icon={<ObsidianIcon name={project.icon ?? PROJECT_ICONS[0]} />}
          label={project.name}
          trailing={project.id === currentProjectId ? <Check /> : undefined}
          onClick={() => onPick(project.id)}
        />
      ))}
      {projects.some((project) => project.id === currentProjectId) ? (
        <>
          <hr />
          <ContextMenuItem
            icon={<FolderOutput />}
            label={t('chat.projects.removeFromProject', 'Remove from project')}
            onClick={() => onPick(null)}
          />
        </>
      ) : null}
    </>
  )
}

/**
 * 一条对话的操作菜单。对话列在哪里——侧边栏的对话列表、项目里——都是这一份。
 */
export function ConversationMenu({
  conversation,
  anchor,
  onClose,
  onTogglePinned,
  onStartSelection,
  onRename,
  onExport,
  projects,
  onMoveToProject,
  confirmingDelete,
  onRequestDelete,
}: {
  conversation: ConversationEntry
  anchor: ContextMenuAnchor
  onClose: (reason: ContextMenuCloseReason | 'picked') => void
  /** 不传则没有置顶这一项（项目里不分置顶） */
  onTogglePinned?: () => void
  /** 不传则没有「选择」这一项（列表不支持多选） */
  onStartSelection?: () => void
  onRename: () => void
  onExport: () => void
  projects?: readonly ChatProject[]
  /** 不传，或没有任何项目时，没有「移到项目」 */
  onMoveToProject?: (projectId: string | null) => void
  confirmingDelete: boolean
  /** 第一下进入待确认，第二下真的删除 */
  onRequestDelete: () => void
}) {
  const { t } = useLanguage()
  const pick = (action: () => void) => () => {
    onClose('picked')
    action()
  }

  return (
    <ContextMenu anchor={anchor} onClose={onClose} label={t('sidebar.chatList.moreActions', 'More actions')}>
      {onTogglePinned ? (
        <ContextMenuItem
          icon={<Pin />}
          label={conversation.isPinned ? t('sidebar.chatList.unpinConversation', 'Unpin') : t('sidebar.chatList.pinConversation', 'Pin')}
          onClick={pick(onTogglePinned)}
        />
      ) : null}
      {onStartSelection ? (
        <ContextMenuItem icon={<CheckSquare />} label={t('chat.projects.select', 'Select')} onClick={pick(onStartSelection)} />
      ) : null}
      <ContextMenuItem icon={<Pencil />} label={t('sidebar.chatList.rename', 'Rename')} onClick={pick(onRename)} />
      {projects && projects.length > 0 && onMoveToProject ? (
        <ContextSubmenu icon={<FolderInput />} label={t('chat.projects.moveToProject', 'Move to project')}>
          <ProjectMenuItems
            projects={projects}
            currentProjectId={conversation.projectId}
            onPick={(projectId) => {
              onClose('picked')
              if (projectId !== conversation.projectId) {
                onMoveToProject(projectId)
              }
            }}
          />
        </ContextSubmenu>
      ) : null}
      <ContextMenuItem icon={<Download />} label={t('sidebar.chatList.exportShort', 'Export')} onClick={pick(onExport)} />
      <hr />
      {/* 第一下只改文案、菜单不关，第二下才删 */}
      <ContextMenuItem
        icon={<Trash2 />}
        danger
        confirming={confirmingDelete}
        label={confirmingDelete ? t('sidebar.chatList.confirmDelete', 'Click again to delete') : t('common.delete', 'Delete')}
        onClick={() => {
          onRequestDelete()
          if (confirmingDelete) onClose('picked')
        }}
      />
    </ContextMenu>
  )
}
