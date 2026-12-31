import { useCallback, useMemo, useSyncExternalStore } from 'react'

import type { AgentConnection } from '../client/connection.ts'
import type { CliSessionRef } from '../core/cli-runtime/types.ts'
import type { ConversationEntry, ConversationPlacement } from '../core/conversations/types.ts'

const NONE: readonly ConversationEntry[] = []

/** The list of conversations, and what is done to it. */
export function useConversationList(connection: AgentConnection) {
  const { conversations } = connection
  const entries = useSyncExternalStore(conversations.subscribe, conversations.getSnapshot) ?? NONE
  const chatList = useMemo(() => [...entries], [entries])

  /** 对话此刻的记录；读最新的，不等下一次渲染。 */
  const getConversation = useCallback((conversationId: string) => connection.conversation(conversationId), [connection])

  const createOrTouchCliConversation = useCallback(
    async (conversationId: string, cliSession: CliSessionRef) => {
      const now = Date.now()
      if (getConversation(conversationId)) {
        await connection.patchConversations([{ id: conversationId, patch: { cliSession, updatedAt: now } }])
        return
      }
      await connection.putConversation({
        ...connection.preferences.get(conversationId),
        id: conversationId,
        title: '',
        createdAt: now,
        updatedAt: now,
        sortKey: now,
        cliSession,
      })
    },
    [connection, getConversation],
  )

  const updateConversationTitle = useCallback(
    (conversationId: string, title: string) => connection.patchConversations([{ id: conversationId, patch: { title } }]),
    [connection],
  )

  const toggleConversationPinned = useCallback(
    (conversationId: string) => {
      const pinned = getConversation(conversationId)?.isPinned === true
      const now = Date.now()
      return connection.patchConversations([
        {
          id: conversationId,
          patch: {
            isPinned: pinned ? null : true,
            pinnedAt: pinned ? null : now,
            sortKey: now,
          },
        },
      ])
    },
    [connection, getConversation],
  )

  /** 移进、移出项目。返回对话是否还在。 */
  const setConversationProject = useCallback(
    async (conversationId: string, projectId: string | null) => {
      if (!getConversation(conversationId)) return false
      await connection.patchConversations([{ id: conversationId, patch: { projectId } }])
      return true
    },
    [connection, getConversation],
  )

  const placeConversation = useCallback(
    (conversationId: string, placement: ConversationPlacement) =>
      connection.patchConversations([
        {
          id: conversationId,
          patch: {
            projectId: placement.projectId,
            isPinned: placement.isPinned || null,
            pinnedAt: placement.isPinned ? (getConversation(conversationId)?.pinnedAt ?? Date.now()) : null,
            ...(placement.sortKey !== undefined && {
              sortKey: placement.sortKey,
            }),
          },
        },
      ]),
    [connection, getConversation],
  )

  const clearConversationsProject = useCallback(
    (projectId: string) =>
      connection.patchConversations(
        (conversations.getSnapshot() ?? [])
          .filter((conversation) => conversation.projectId === projectId)
          .map(({ id }) => ({ id, patch: { projectId: null } })),
      ),
    [connection, conversations],
  )

  const deleteConversation = useCallback((conversationId: string) => connection.removeConversations([conversationId]), [connection])

  return {
    chatList,
    getConversation,
    createOrTouchCliConversation,
    updateConversationTitle,
    toggleConversationPinned,
    setConversationProject,
    placeConversation,
    clearConversationsProject,
    deleteConversation,
  }
}
