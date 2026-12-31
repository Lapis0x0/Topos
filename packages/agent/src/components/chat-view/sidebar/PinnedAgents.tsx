import { useMemo, useSyncExternalStore } from 'react'

import { useApp } from '../../../contexts/app-context.tsx'
import { useLanguage } from '../../../contexts/language-context.tsx'
import { useSettings } from '../../../contexts/settings-context.tsx'
import type { CliRuntimeScope } from '../../../core/cli-runtime/index.ts'
import { useAgentDisplay } from '../agent-picker/AgentPicker.tsx'
import { type AgentRef, getAgentRuntimeId, parseAgentRef, serializeAgentRef, togglePinnedAgent } from '../agent-picker/agentRef.ts'

import { SIDEBAR_FADE_ATTRIBUTE, SIDEBAR_ITEM_ATTRIBUTE } from './sidebarToggleMotion.ts'

/** 还没查完，或者这台电脑上没装的 CLI 不显示，但不从设置里删掉：装上后它还在。 */
function useVisiblePinnedAgents(cliRuntimeScope: CliRuntimeScope): AgentRef[] {
  const pinned = useSettings().settings.chatOptions.pinnedAgents
  const installed = useSyncExternalStore(cliRuntimeScope.subscribeToInstallations, cliRuntimeScope.getInstalledRuntimes)
  return useMemo(
    () =>
      (pinned ?? []).flatMap((value) => {
        const ref = parseAgentRef(value)
        return ref && installed?.has(getAgentRuntimeId(ref)) ? [ref] : []
      }),
    [installed, pinned],
  )
}

function PinnedAgentButton({
  agent,
  cliRuntimeScope,
  compact,
  onStart,
}: {
  agent: AgentRef
  cliRuntimeScope: CliRuntimeScope
  compact: boolean
  onStart: (ref: AgentRef) => void
}) {
  const { t } = useLanguage()
  const app = useApp()
  const { settings, updateSettings } = useSettings()
  const display = useAgentDisplay(agent, cliRuntimeScope)
  const label = t('chat.agentPicker.newChatWith', 'New chat with {name}').replace('{name}', display.name)

  const unpin = () => {
    const pinned = settings.chatOptions.pinnedAgents ?? []
    const next = togglePinnedAgent(pinned, agent)
    void updateSettings((latest) => ({
      ...latest,
      chatOptions: { ...latest.chatOptions, pinnedAgents: [...next] },
    })).catch((error: unknown) => {
      console.error('Failed to unpin agent', error)
    })
  }

  return (
    <button
      type="button"
      className={`topos-agent-chat-sidebar-pinned-agent${compact ? ' topos-agent-is-compact' : ''}`}
      aria-label={label}
      onClick={() => onStart(agent)}
      onContextMenu={(event) => {
        event.preventDefault()
        app.showMenu(
          [
            {
              title: label,
              icon: 'square-pen',
              onClick: () => onStart(agent),
            },
            {
              title: t('chat.agentPicker.unpinShort', 'Unpin'),
              icon: 'pin-off',
              onClick: unpin,
            },
          ],
          event,
        )
      }}
    >
      <span className="topos-agent-chat-sidebar-pinned-agent-icon" {...{ [SIDEBAR_ITEM_ATTRIBUTE]: `agent:${serializeAgentRef(agent)}` }}>
        {display.icon}
      </span>
      {compact ? null : (
        <span className="topos-agent-chat-sidebar-pinned-agent-name" {...{ [SIDEBAR_FADE_ATTRIBUTE]: `name:${serializeAgentRef(agent)}` }}>
          {/* 一行只有 48px，名字取第一个词（Claude Code → Claude），
              完整名字在 aria-label 里 */}
          {display.name.split(' ')[0]}
        </span>
      )}
    </button>
  )
}

/**
 * 侧边栏「新对话」下方的一行常用 Agent：点一下用它开新对话，右键取消钉住。
 * 没钉任何 Agent 时整行不出现。窄轨里只剩图标，竖着排。
 */
export function PinnedAgents({
  cliRuntimeScope,
  compact,
  onStart,
}: {
  cliRuntimeScope: CliRuntimeScope
  compact: boolean
  onStart: (ref: AgentRef) => void
}) {
  const agents = useVisiblePinnedAgents(cliRuntimeScope)
  if (agents.length === 0) return null
  return (
    <div className={`topos-agent-chat-sidebar-pinned${compact ? ' topos-agent-is-compact' : ''}`}>
      {agents.map((agent) => (
        <PinnedAgentButton
          key={serializeAgentRef(agent)}
          agent={agent}
          cliRuntimeScope={cliRuntimeScope}
          compact={compact}
          onStart={onStart}
        />
      ))}
    </div>
  )
}
