import { Search, X } from '../../../platform/icons.tsx'
import { Platform } from '../../../platform/app.ts'
import type { KeyboardEvent, RefObject } from 'react'

import { useLanguage } from '../../../contexts/language-context.tsx'
import { isInstanceOf } from '../../../utils/dom/window-context.ts'
import { resolveChatListSearchKeyboardAction } from '../ChatHistoryList.tsx'

import { SIDEBAR_ITEM_ATTRIBUTE } from './sidebarToggleMotion.ts'

/**
 * 搜索框只拦「没有注册给 keymap scope 的键」的冒泡，避免打字漏到宿主热键。
 * 已注册的快捷键（含 Escape）放行，动作由对话列表的 scope 执行（见
 * registerChatListPanelKeys），这里不再执行一遍。
 */
export function handleSidebarSearchKeyDown(event: KeyboardEvent<HTMLInputElement>) {
  if (event.key === 'Escape') return
  if (resolveChatListSearchKeyboardAction(event, Platform.isMacOS)) return
  event.stopPropagation()
}

/**
 * 侧边栏标题栏里的搜索：平时是一个放大镜，点了原地向左长成搜索框。没打字之前
 * 列表一概不动。
 */
export function SidebarSearch({
  open,
  query,
  inputRef,
  onOpen,
  onClose,
  onQueryChange,
  onFocusChange,
}: {
  open: boolean
  query: string
  inputRef: RefObject<HTMLInputElement | null>
  onOpen: () => void
  onClose: () => void
  onQueryChange: (query: string) => void
  onFocusChange: (focused: boolean) => void
}) {
  const { t } = useLanguage()
  const label = t('sidebar.chatSidebar.search', 'Search conversations')
  return (
    <div className="topos-agent-chat-sidebar-search-anchor">
      <div className={`topos-agent-chat-sidebar-search${open ? ' topos-agent-is-open' : ''}`} {...{ [SIDEBAR_ITEM_ATTRIBUTE]: 'search' }}>
        <button
          type="button"
          className="topos-agent-icon-button topos-agent-chat-sidebar-search-button"
          aria-label={open ? undefined : label}
          aria-hidden={open || undefined}
          tabIndex={open ? -1 : undefined}
          onClick={onOpen}
        >
          <Search size={16} />
        </button>
        <input
          ref={inputRef}
          type="text"
          className="topos-agent-chat-sidebar-search-input"
          value={query}
          placeholder={label}
          spellCheck={false}
          tabIndex={open ? undefined : -1}
          onChange={(event) => onQueryChange(event.target.value)}
          onKeyDown={handleSidebarSearchKeyDown}
          onFocus={() => onFocusChange(true)}
          onBlur={(event) => {
            onFocusChange(false)
            // 没打字就点了别处，缩回去；切到别的窗口时焦点还记在输入框上，不算
            const input = event.currentTarget
            const next = event.relatedTarget
            if (
              query === '' &&
              input.ownerDocument.activeElement !== input &&
              !(isInstanceOf(next, Node) && input.parentElement?.contains(next))
            ) {
              onClose()
            }
          }}
        />
        <button
          type="button"
          className="topos-agent-icon-button topos-agent-chat-sidebar-search-close"
          aria-label={t('sidebar.chatSidebar.closeSearch', 'Close search')}
          tabIndex={open ? undefined : -1}
          onClick={onClose}
        >
          <X size={14} />
        </button>
      </div>
    </div>
  )
}
