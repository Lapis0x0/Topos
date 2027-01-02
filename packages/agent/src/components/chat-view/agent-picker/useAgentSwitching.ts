import { useCallback, useMemo } from 'react'

import type { CliRuntimeId } from '../../../core/cli-runtime/index.ts'

import { type AgentRef, getAgentRuntimeId, agentOf } from './agentRef.ts'

/** 切换运行时时要落在哪个对话上。 */
export type CliConversationTarget = {
  newConversation?: boolean
  profileId?: string
}

/**
 * 「换到某个 Agent」与「用某个 Agent 开新对话」的唯一实现，头部的 Agent
 * 选择器、侧边栏的新对话菜单和钉住的 Agent 都走这里。
 *
 * 跨运行时一步到位：把「开新对话」和 Hermes profile 一并交给运行时切换，让它
 * 直接落在最终要用的对话上。不能先切过去再开新对话——中间那个对话会当一轮
 * 当前对话，围绕当前对话的 effect 已经对它发起了异步操作，紧接着它就被换掉、
 * 运行时被释放，那些操作全都落空报错。
 */
export function useAgentSwitching({
  activeRuntimeId,
  activeProfileId,
  handleRuntimeChange,
  handleNewChat,
  switchProfile,
}: {
  activeRuntimeId: CliRuntimeId
  activeProfileId: string | undefined
  handleRuntimeChange: (runtimeId: CliRuntimeId, target?: CliConversationTarget) => void
  handleNewChat: () => void
  switchProfile: (profileId: string | undefined) => void
}) {
  const currentAgent = useMemo(() => agentOf(activeRuntimeId, activeProfileId), [activeRuntimeId, activeProfileId])

  const run = useCallback(
    (ref: AgentRef, newChat: boolean) => {
      const runtimeId = getAgentRuntimeId(ref)
      const profileId = ref.kind === 'cli' ? undefined : ref.profileId
      if (runtimeId !== activeRuntimeId) {
        handleRuntimeChange(runtimeId, { newConversation: newChat, profileId })
      } else if (ref.kind !== 'cli' && profileId !== activeProfileId) {
        // 换 profile 本身就开一个该 profile 下的新对话
        switchProfile(profileId)
      } else if (newChat) {
        handleNewChat()
      }
    },
    [activeRuntimeId, handleNewChat, handleRuntimeChange, activeProfileId, switchProfile],
  )

  const switchAgent = useCallback((ref: AgentRef) => run(ref, false), [run])
  const startNewChatWithAgent = useCallback((ref: AgentRef) => run(ref, true), [run])

  return { currentAgent, switchAgent, startNewChatWithAgent }
}
