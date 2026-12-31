import { isToposError } from '@topos/core/client'
import { Switch } from '@topos/ui'
import { useCallback, useEffect, useState } from 'react'

import { useApp } from '../../contexts/app-context.tsx'
import { useLanguage, type Translate } from '../../contexts/language-context.tsx'
import type { CliConversationController } from '../../core/cli-runtime/index.ts'
import type { CliRuntimeId, CliRuntimeMcpServerStatus } from '../../core/cli-runtime/types.ts'
import type { App } from '../../platform/app.ts'

type McpServerStatusProps = {
  runtimeId: CliRuntimeId
  controller: CliConversationController | null
  isActive: () => boolean
}

/** 当前对话加载的 MCP 服务器和它们的状态。 */
export function openMcpServers(app: App, t: Translate, props: McpServerStatusProps): void {
  app.modals.show({
    title: t('chat.mcpServers.title', 'MCP servers'),
    className: 'topos-agent-modal--wide',
    render: () => <McpServerStatusModalContent {...props} />,
  })
}

type LoadErrorKind = 'no-session' | 'codex-unsupported' | 'generic'
type RowAction = 'toggle' | 'reconnect'

const getErrorMessage = (error: unknown): string => (error instanceof Error ? error.message : String(error))

const STATUS_ORDER: CliRuntimeMcpServerStatus['status'][] = ['failed', 'needs-auth', 'pending', 'connected', 'disabled', 'unknown']

function statusLabel(status: CliRuntimeMcpServerStatus['status'], t: (keyPath: string, fallback?: string) => string): string {
  switch (status) {
    case 'connected':
      return t('chat.mcpServers.statusConnected', '已连接')
    case 'failed':
      return t('chat.mcpServers.statusFailed', '连接失败')
    case 'needs-auth':
      return t('chat.mcpServers.statusNeedsAuth', '需要登录')
    case 'pending':
      return t('chat.mcpServers.statusPending', '连接中')
    case 'disabled':
      return t('chat.mcpServers.statusDisabled', '已禁用')
    case 'unknown':
      return t('chat.mcpServers.statusUnknown', '状态未知')
  }
}

function McpServerStatusModalContent({ runtimeId, controller, isActive }: McpServerStatusProps) {
  const { t } = useLanguage()
  const app = useApp()

  const [loading, setLoading] = useState(true)
  const [loadErrorKind, setLoadErrorKind] = useState<LoadErrorKind | null>(null)
  const [servers, setServers] = useState<CliRuntimeMcpServerStatus[]>([])
  const [rowBusy, setRowBusy] = useState<Record<string, RowAction>>({})
  const [rowError, setRowError] = useState<Record<string, string>>({})

  const refresh = useCallback(async () => {
    setLoading(true)
    setLoadErrorKind(null)
    if (!controller) {
      setServers([])
      setLoadErrorKind('no-session')
      setLoading(false)
      return
    }
    try {
      const statuses = await controller.mcpServerStatus()
      setServers([...statuses])
    } catch (error) {
      const kind: LoadErrorKind = isToposError(error, 'UNKNOWN_METHOD') ? 'codex-unsupported' : 'generic'
      console.warn('Failed to load MCP server status', error)
      setServers([])
      setLoadErrorKind(kind)
    } finally {
      setLoading(false)
    }
  }, [controller])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const clearRowError = useCallback((name: string) => {
    setRowError((prev) => {
      const { [name]: _removed, ...rest } = prev
      return rest
    })
  }, [])

  const runRowAction = useCallback(
    async (name: string, action: RowAction, run: () => Promise<void>) => {
      if (!isActive()) {
        app.notice(t('chat.mcpServers.runtimeSwitched', '运行时已切换，此操作已取消。'))
        return
      }
      setRowBusy((prev) => ({ ...prev, [name]: action }))
      clearRowError(name)
      try {
        await run()
        await refresh()
      } catch (error) {
        const message = getErrorMessage(error)
        console.warn(`MCP server ${action} failed`, error)
        setRowError((prev) => ({ ...prev, [name]: message }))
        app.notice(t('chat.mcpServers.actionError', '操作失败：{error}').replace('{error}', message))
      } finally {
        setRowBusy((prev) => {
          const { [name]: _removed, ...rest } = prev
          return rest
        })
      }
    },
    [app, clearRowError, isActive, refresh, t],
  )

  const handleToggle = useCallback(
    (server: CliRuntimeMcpServerStatus, enabled: boolean) => {
      void runRowAction(server.name, 'toggle', async () => {
        if (!controller) throw new Error('No active CLI session.')
        await controller.toggleMcpServer(server.name, enabled)
      })
    },
    [controller, runRowAction],
  )

  const handleReconnect = useCallback(
    (server: CliRuntimeMcpServerStatus) => {
      void runRowAction(server.name, 'reconnect', async () => {
        if (!controller) throw new Error('No active CLI session.')
        await controller.reconnectMcpServer(server.name)
      })
    },
    [controller, runRowAction],
  )

  const sortedServers = [...servers].sort((a, b) => STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status))

  return (
    <div className="topos-agent-mcp-status-modal">
      <div className="topos-agent-mcp-status-toolbar">
        {runtimeId === 'codex' && (
          <div className="topos-agent-mcp-status-readonly-note">
            {t('chat.mcpServers.codexReadOnlyNote', 'Codex 的 MCP 服务器状态为只读展示，如需开关或重连请在终端中操作。')}
          </div>
        )}
        <button type="button" className="topos-agent-button" disabled={loading} onClick={() => void refresh()}>
          {t('chat.mcpServers.refresh', '刷新')}
        </button>
      </div>

      {loading ? (
        <div className="topos-agent-cli-native-modal-placeholder">{t('chat.mcpServers.placeholder', '正在加载 MCP 服务器状态…')}</div>
      ) : loadErrorKind ? (
        <div className="topos-agent-mcp-status-empty">
          {loadErrorKind === 'no-session'
            ? t('chat.mcpServers.noActiveSession', '当前没有活跃的会话，请先发送一条消息以启动 CLI 会话。')
            : loadErrorKind === 'codex-unsupported'
              ? t('chat.mcpServers.codexUnsupportedVersion', '当前 Codex CLI 版本不支持查询 MCP 服务器状态，请升级 Codex CLI 后重试。')
              : t('chat.mcpServers.loadError', '无法加载 MCP 服务器状态。')}
        </div>
      ) : sortedServers.length === 0 ? (
        <div className="topos-agent-mcp-status-empty">{t('chat.mcpServers.empty', '当前会话没有配置任何 MCP 服务器。')}</div>
      ) : (
        <div className="topos-agent-mcp-status-list">
          {sortedServers.map((server) => {
            const busy = rowBusy[server.name]
            const error = rowError[server.name]
            const canReconnect =
              !server.readOnly && (server.status === 'failed' || server.status === 'pending' || server.status === 'needs-auth')
            return (
              <div key={server.name} className={`topos-agent-mcp-status-row ${busy ? 'topos-agent-is-busy' : ''}`}>
                <div className="topos-agent-mcp-status-row-main">
                  <div className="topos-agent-mcp-status-row-title">
                    {server.name}
                    <span className={`topos-agent-mcp-status-badge topos-agent-is-${server.status}`}>{statusLabel(server.status, t)}</span>
                    {server.toolCount !== undefined && (
                      <span className="topos-agent-mcp-status-meta">
                        {t('chat.mcpServers.toolCount', '{count} 个工具').replace('{count}', String(server.toolCount))}
                      </span>
                    )}
                    {server.scope && <span className="topos-agent-mcp-status-meta">{server.scope}</span>}
                  </div>
                  {(server.errorMessage || error) && <div className="topos-agent-mcp-status-row-error">{error ?? server.errorMessage}</div>}
                </div>
                {!server.readOnly && (
                  <div className="topos-agent-mcp-status-row-actions">
                    {canReconnect && (
                      <button type="button" className="topos-agent-button" disabled={!!busy} onClick={() => handleReconnect(server)}>
                        {t('chat.mcpServers.reconnect', '重连')}
                      </button>
                    )}
                    <Switch
                      label={server.name}
                      checked={server.status !== 'disabled'}
                      disabled={!!busy}
                      onChange={(value) => handleToggle(server, value)}
                    />
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
