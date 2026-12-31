import { describe, it, expect } from 'vitest'

import type { ConversationEntry } from '../../core/conversations/types.ts'

import { getSortKeyAfterMove, partitionChatHistory, sortUserChatList } from './chat-history-list.ts'

const makeChat = (id: string, extra: Partial<ConversationEntry> = {}): ConversationEntry => ({
  id,
  title: id,
  createdAt: 0,
  updatedAt: 0,
  sortKey: 0,
  cliSession: { runtimeId: 'codex', nativeSessionId: id },
  ...extra,
})

describe('partitionChatHistory', () => {
  it('keeps pins outside the recent limit and surfaces the current archive item', () => {
    const chats = [makeChat('a'), makeChat('b'), makeChat('c'), makeChat('pin', { isPinned: true })]

    const withoutCurrent = partitionChatHistory({ chatList: chats, currentConversationId: '', recentLimit: 2 })

    expect(withoutCurrent.activeChatList.map((chat) => chat.id)).toEqual(['pin', 'a', 'b'])
    expect(withoutCurrent.archivedChatList.map((chat) => chat.id)).toEqual(['c'])

    const withCurrent = partitionChatHistory({ chatList: chats, currentConversationId: 'c', recentLimit: 2 })

    expect(withCurrent.activeChatList.map((chat) => chat.id)).toContain('c')
    expect(withCurrent.archivedChatList).toEqual([])
  })
})

describe('sortUserChatList', () => {
  it('orders conversations by sort key, not by activity', () => {
    const chats = [makeChat('a', { updatedAt: 99, sortKey: 1 }), makeChat('b', { updatedAt: 10, sortKey: 2 })]
    expect(sortUserChatList(chats).map((chat) => chat.id)).toEqual(['b', 'a'])
  })

  it('puts pinned conversations first', () => {
    const chats = [makeChat('a', { sortKey: 20 }), makeChat('b', { isPinned: true, sortKey: 10 })]
    expect(sortUserChatList(chats).map((chat) => chat.id)).toEqual(['b', 'a'])
  })
})

describe('getSortKeyAfterMove', () => {
  const keyed = (id: string, sortKey: number) => makeChat(id, { sortKey })
  // 显示顺序：sortKey 从大到小
  const list = [keyed('a', 40), keyed('b', 30), keyed('c', 20), keyed('d', 10)]
  const reorder = (fromIndex: number, toIndex: number) => {
    const sortKey = getSortKeyAfterMove(list, fromIndex, toIndex)
    const moved = list.map((chat, index) => (index === fromIndex ? { ...chat, sortKey } : chat))
    return sortUserChatList(moved).map((chat) => chat.id)
  }

  it('lands where it was dropped, like arrayMove', () => {
    expect(reorder(3, 1)).toEqual(['a', 'd', 'b', 'c'])
    expect(reorder(0, 2)).toEqual(['b', 'c', 'a', 'd'])
  })

  it('moves to either end', () => {
    expect(reorder(2, 0)).toEqual(['c', 'a', 'b', 'd'])
    expect(reorder(1, 3)).toEqual(['a', 'c', 'd', 'b'])
  })
})
