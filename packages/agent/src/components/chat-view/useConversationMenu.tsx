import { Ellipsis } from '../../platform/icons.tsx'
import { Platform } from '../../platform/app.ts'
import { type MouseEvent, type ReactNode, useId, useState } from 'react'

import { useLanguage } from '../../contexts/language-context.tsx'
import type { ConversationEntry } from '../../core/conversations/types.ts'
import type { ChatProject } from '../../types/project.types.ts'

import type { ContextMenuAnchor } from './ContextMenu.tsx'
import { ConversationMenu } from './ConversationMenu.tsx'
import { useDeleteConfirmation } from './useDeleteConfirmation.ts'
import { useLongPress } from './useLongPress.ts'

/** 对话菜单要用到的动作，由 Chat 提供 */
export type ConversationActions = {
  onMoveToProject: (conversationId: string, projectId: string | null) => unknown
  onDeleteConversation: (conversationId: string) => void | Promise<void>
  onUpdateTitle: (conversationId: string, newTitle: string) => void | Promise<void>
  onExportConversation: (conversationId: string) => void | Promise<void>
}

export type ConversationMenuController = {
  /** 打开着的菜单，渲染在列表旁边 */
  element: ReactNode
  openId: string | null
  editingId: string | null
  open: (conversationId: string, anchor: ContextMenuAnchor) => void
  close: () => void
  /** title 为 null 表示放弃改名 */
  finishEdit: (conversationId: string, title: string | null) => void
}

/**
 * 项目里的对话列表（侧边栏、项目主页）共用的菜单状态：哪一条的菜单开着、哪一条
 * 在改名、删除等不等确认。一个列表用一份。
 */
export function useConversationMenu({
  conversations,
  projects,
  actions,
  onStartSelection,
  onTogglePinned,
  onRename,
}: {
  conversations: readonly ConversationEntry[]
  projects: readonly ChatProject[]
  actions: ConversationActions
  /** 列表支持多选时，菜单里多一项「选择」 */
  onStartSelection?: (conversationId: string) => void
  /** 不传则没有置顶这一项（项目里不分置顶） */
  onTogglePinned?: (conversationId: string) => unknown
  /** 不传就在列表那一行里改名 */
  onRename?: (conversationId: string) => void
}): ConversationMenuController {
  const [menu, setMenu] = useState<{
    conversationId: string
    anchor: ContextMenuAnchor
  } | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const run = (action: () => unknown, failure: string) => {
    void Promise.resolve(action()).catch((error: unknown) => {
      console.error(failure, error)
    })
  }
  const deletion = useDeleteConfirmation((conversationId) =>
    run(() => actions.onDeleteConversation(conversationId), 'Failed to delete conversation'),
  )
  const close = () => {
    setMenu(null)
    deletion.reset()
  }
  const conversation = menu ? conversations.find((chat) => chat.id === menu.conversationId) : undefined

  return {
    element:
      menu && conversation ? (
        <ConversationMenu
          key={conversation.id}
          conversation={conversation}
          anchor={menu.anchor}
          onClose={close}
          onStartSelection={onStartSelection ? () => onStartSelection(conversation.id) : undefined}
          onTogglePinned={onTogglePinned ? () => run(() => onTogglePinned(conversation.id), 'Failed to pin conversation') : undefined}
          onRename={() => (onRename ?? setEditingId)(conversation.id)}
          onExport={() => run(() => actions.onExportConversation(conversation.id), 'Failed to export conversation')}
          projects={projects}
          onMoveToProject={(projectId) => run(() => actions.onMoveToProject(conversation.id, projectId), 'Failed to move conversation')}
          confirmingDelete={deletion.confirmingId === conversation.id}
          onRequestDelete={() => deletion.request(conversation.id)}
        />
      ) : null,
    openId: menu?.conversationId ?? null,
    editingId,
    open: (conversationId, anchor) => setMenu({ conversationId, anchor }),
    close,
    finishEdit: (conversationId, title) => {
      setEditingId(null)
      if (title === null) return
      run(() => actions.onUpdateTitle(conversationId, title), 'Failed to update conversation title')
    },
  }
}

/** 一行对话的按钮：点击打开，右键、移动端长按打开菜单（默认是这一条的菜单） */
export function useConversationRowProps({
  conversationId,
  menu,
  onSelect,
  onOpenMenu = (anchor) => menu.open(conversationId, anchor),
}: {
  conversationId: string
  menu: ConversationMenuController
  onSelect: (conversationId: string, event: MouseEvent<HTMLButtonElement>) => void
  onOpenMenu?: (anchor: ContextMenuAnchor) => void
}) {
  const isMobile = Platform.isMobile
  const longPress = useLongPress<HTMLButtonElement>({
    enabled: isMobile,
    onLongPress: (element) => onOpenMenu({ element }),
  })
  return {
    ...longPress.handlers,
    onPointerLeave: longPress.cancel,
    onClick: (event: MouseEvent<HTMLButtonElement>) => {
      if (!longPress.consumeClick()) onSelect(conversationId, event)
    },
    onContextMenu: (event: MouseEvent<HTMLButtonElement>) => {
      event.preventDefault()
      // 安卓长按也会发这个事件，移动端一律走上面的长按
      if (isMobile) return
      onOpenMenu({
        element: event.currentTarget,
        pointer: { x: event.clientX, y: event.clientY },
      })
    },
  }
}

/** 行尾悬停出现的 ⋯。移动端没有，用长按 */
export function ConversationMoreButton({
  conversationId,
  menu,
  className,
}: {
  conversationId: string
  menu: ConversationMenuController
  className: string
}) {
  const { t } = useLanguage()
  const labelId = useId()
  const open = menu.openId === conversationId
  if (Platform.isMobile) return null
  return (
    <button
      type="button"
      className={className}
      aria-labelledby={labelId}
      aria-haspopup="menu"
      aria-expanded={open}
      onClick={(event) => {
        if (open) menu.close()
        else menu.open(conversationId, { element: event.currentTarget })
      }}
    >
      <Ellipsis size={15} />
      <span id={labelId} className="topos-agent-sr-only">
        {t('sidebar.chatList.moreActions', 'More actions')}
      </span>
    </button>
  )
}
