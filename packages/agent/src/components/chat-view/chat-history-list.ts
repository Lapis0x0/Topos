import type { ConversationEntry } from '../../core/conversations/types.ts'

/** 项目里的对话，按用户拖出来的顺序（项目里不分置顶） */
export const selectProjectConversations = (chatList: readonly ConversationEntry[], projectId: string): ConversationEntry[] =>
  chatList.filter((chat) => chat.projectId === projectId).sort((a, b) => b.sortKey - a.sortKey || a.id.localeCompare(b.id))

/** 用户自己的对话：置顶的在前，两组各自按用户拖出来的顺序 */
export function sortUserChatList<T extends ConversationEntry>(chatList: readonly T[]): T[] {
  return [...chatList].sort((a, b) => {
    const aPinned = a.isPinned ? 1 : 0
    const bPinned = b.isPinned ? 1 : 0
    if (aPinned !== bPinned) return bPinned - aPinned
    return b.sortKey - a.sortKey || a.id.localeCompare(b.id)
  })
}

/**
 * 一个对话插进 `list` 的第 `index` 位时它的 sortKey：取上下两个邻居的中间值，
 * 只改这一项。`list` 是目标那一组的完整列表（没折叠、没截断），按显示顺序
 * 排好（sortKey 从大到小），不含要插进来的这一项。
 */
export function getSortKeyForInsert(list: readonly ConversationEntry[], index: number): number {
  const above = list[index - 1]
  const below = list[index]
  if (above && below) {
    return (above.sortKey + below.sortKey) / 2
  }
  if (above) return above.sortKey - 1
  if (below) return below.sortKey + 1
  return Date.now()
}

/**
 * 同一组里把第 `fromIndex` 项拖到第 `toIndex` 位（arrayMove 的语义）时它的
 * 新 sortKey。
 */
export function getSortKeyAfterMove(list: readonly ConversationEntry[], fromIndex: number, toIndex: number): number {
  return getSortKeyForInsert(
    list.filter((_, index) => index !== fromIndex),
    toIndex,
  )
}

/** 列表里直接列出最近的 `recentLimit` 个没置顶的对话，其余的收进归档。 */
export function partitionChatHistory({
  chatList,
  currentConversationId,
  recentLimit = 50,
}: {
  chatList: ConversationEntry[]
  currentConversationId: string
  recentLimit?: number
}): {
  activeChatList: ConversationEntry[]
  archivedChatList: ConversationEntry[]
} {
  const pinned = chatList.filter((chat) => chat.isPinned)
  const others = chatList.filter((chat) => !chat.isPinned)
  const active = others.slice(0, recentLimit)
  const archived = others.slice(recentLimit)
  // 正在看的对话总在列表里
  const current = archived.findIndex((chat) => chat.id === currentConversationId)
  if (current !== -1) active.push(...archived.splice(current, 1))
  return { activeChatList: [...pinned, ...active], archivedChatList: archived }
}
