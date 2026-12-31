import { Switch } from '@topos/ui'
import { useCallback, useEffect, useMemo, useState } from 'react'

import { useApp } from '../../contexts/app-context.tsx'
import { useLanguage, type Translate } from '../../contexts/language-context.tsx'
import type {
  ClaudeAvailablePlugin,
  ClaudeInstalledPlugin,
  ClaudePluginChange,
  ClaudePluginScope,
} from '../../core/cli-runtime/claude-plugins.ts'
import type { CliConversationController, CliRuntimeScope } from '../../core/cli-runtime/index.ts'
import type { App } from '../../platform/app.ts'

type ClaudePluginManagerProps = {
  scope: CliRuntimeScope
  controller: CliConversationController | null
  isActive: () => boolean
  refreshCliSkills?: () => void
}

/** 已安装的 Claude Code 插件，和能从 Marketplace 安装的。 */
export function openClaudePlugins(app: App, t: Translate, props: ClaudePluginManagerProps): void {
  app.modals.show({
    title: t('chat.claudePlugins.title', 'Manage Plugins'),
    className: 'topos-agent-modal--wide',
    render: () => <ClaudePluginManagerModalContent {...props} />,
  })
}

type PluginManagerTab = 'installed' | 'browse'

const getErrorMessage = (error: unknown): string => (error instanceof Error ? error.message : String(error))

/** Display id sans the `@marketplace` suffix the CLI appends to installed plugin ids. */
const stripMarketplaceSuffix = (id: string): string => id.split('@')[0] ?? id

/** CLI `pluginId` is already the full `name@marketplace` install id. */
const availablePluginKey = (item: ClaudeAvailablePlugin): string => item.pluginId

function ClaudePluginManagerModalContent({ scope: runtimeScope, controller, isActive, refreshCliSkills }: ClaudePluginManagerProps) {
  const { t } = useLanguage()
  const app = useApp()

  const [tab, setTab] = useState<PluginManagerTab>('installed')
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [installed, setInstalled] = useState<ClaudeInstalledPlugin[]>([])
  const [available, setAvailable] = useState<ClaudeAvailablePlugin[]>([])
  const [rowBusy, setRowBusy] = useState<Record<string, ClaudePluginChange['action']>>({})
  const [rowError, setRowError] = useState<Record<string, string>>({})
  const [searchQuery, setSearchQuery] = useState('')
  const [installScopeByKey, setInstallScopeByKey] = useState<Record<string, ClaudePluginScope>>({})

  const refresh = useCallback(async () => {
    setLoading(true)
    setLoadError(false)
    try {
      const result = await runtimeScope.claudePlugins()
      if (!result.ok) {
        console.warn('Failed to list Claude plugins', result.error)
        setLoadError(true)
        setInstalled([])
        setAvailable([])
        return
      }
      setInstalled(result.data.installed)
      setAvailable(result.data.available)
    } catch (error) {
      console.warn('Failed to list Claude plugins', error)
      setLoadError(true)
    } finally {
      setLoading(false)
    }
  }, [runtimeScope])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const showCliFallbackNotice = useCallback(() => {
    app.notice(t('chat.claudePlugins.cliFallback', '插件操作失败，请在终端使用 claude plugin 管理。'))
  }, [app, t])

  const hotRefreshAfterMutation = useCallback(async () => {
    if (!controller || !isActive()) return
    try {
      await controller.reloadPlugins()
    } catch (error) {
      console.warn('Failed to hot-reload Claude plugins', error)
    }
    refreshCliSkills?.()
  }, [controller, isActive, refreshCliSkills])

  const runRowAction = useCallback(
    async (key: string, change: ClaudePluginChange) => {
      const { action } = change
      setRowBusy((prev) => ({ ...prev, [key]: action }))
      setRowError((prev) => {
        const { [key]: _removed, ...rest } = prev
        return rest
      })
      try {
        const result = await runtimeScope.changeClaudePlugin(change)
        if (!result.ok) {
          console.warn(`Claude plugin ${action} failed`, result.error)
          setRowError((prev) => ({ ...prev, [key]: result.error }))
          showCliFallbackNotice()
          return
        }
        await refresh()
        await hotRefreshAfterMutation()
      } catch (error) {
        console.warn(`Claude plugin ${action} failed`, error)
        setRowError((prev) => ({ ...prev, [key]: getErrorMessage(error) }))
        showCliFallbackNotice()
      } finally {
        setRowBusy((prev) => {
          const { [key]: _removed, ...rest } = prev
          return rest
        })
      }
    },
    [hotRefreshAfterMutation, refresh, runtimeScope, showCliFallbackNotice],
  )

  const installedIds = useMemo(() => new Set(installed.map((item) => item.id)), [installed])
  const isAvailablePluginInstalled = useCallback(
    (item: ClaudeAvailablePlugin) => installedIds.has(availablePluginKey(item)),
    [installedIds],
  )

  const filteredAvailable = useMemo(() => {
    const query = searchQuery.trim().toLowerCase()
    if (!query) return available
    return available.filter((item) =>
      [item.name, item.pluginId, item.marketplaceName, item.description ?? ''].join(' ').toLowerCase().includes(query),
    )
  }, [available, searchQuery])

  const handleToggleInstalled = (item: ClaudeInstalledPlugin, enabled: boolean) =>
    void runRowAction(item.id, { action: enabled ? 'enable' : 'disable', id: item.id, scope: item.scope as ClaudePluginScope })

  const handleUninstallInstalled = async (item: ClaudeInstalledPlugin) => {
    const confirmed = await app.confirm({
      title: t('chat.claudePlugins.uninstallConfirmTitle', 'Uninstall plugin'),
      message: t('chat.claudePlugins.uninstallConfirmMessage', 'Uninstall "{name}"? This cannot be undone.').replace(
        '{name}',
        stripMarketplaceSuffix(item.id),
      ),
      ctaText: t('chat.claudePlugins.uninstall', 'Uninstall'),
    })
    if (confirmed) await runRowAction(item.id, { action: 'uninstall', id: item.id, scope: item.scope as ClaudePluginScope })
  }

  const handleInstallAvailable = (item: ClaudeAvailablePlugin) => {
    const key = availablePluginKey(item)
    void runRowAction(key, { action: 'install', id: key, scope: installScopeByKey[key] ?? 'user' })
  }

  const scopeOptions = {
    user: t('chat.claudePlugins.scopeUser', '用户'),
    project: t('chat.claudePlugins.scopeProject', '项目'),
    local: t('chat.claudePlugins.scopeLocal', '本地'),
  }

  return (
    <div className="topos-agent-claude-plugins-modal">
      <div className="topos-agent-claude-plugins-tabs">
        <button
          type="button"
          className={`topos-agent-claude-plugins-tab ${tab === 'installed' ? 'topos-agent-is-active' : ''}`}
          onClick={() => setTab('installed')}
        >
          {t('chat.claudePlugins.tabInstalled', '已安装')}
          <span className="topos-agent-claude-plugins-tab-count">{installed.length}</span>
        </button>
        <button
          type="button"
          className={`topos-agent-claude-plugins-tab ${tab === 'browse' ? 'topos-agent-is-active' : ''}`}
          onClick={() => setTab('browse')}
        >
          {t('chat.claudePlugins.tabBrowse', '浏览安装')}
        </button>
      </div>

      {loading ? (
        <div className="topos-agent-cli-native-modal-placeholder">{t('chat.claudePlugins.placeholder', '正在加载插件信息…')}</div>
      ) : loadError ? (
        <div className="topos-agent-claude-plugins-empty">
          <div>{t('chat.claudePlugins.loadError', '无法加载插件信息。')}</div>
          <div className="topos-agent-claude-plugins-empty-hint">
            {t('chat.claudePlugins.cliFallback', '插件操作失败，请在终端使用 claude plugin 管理。')}
          </div>
        </div>
      ) : tab === 'installed' ? (
        installed.length === 0 ? (
          <div className="topos-agent-claude-plugins-empty">{t('chat.claudePlugins.installedEmpty', '还没有安装任何插件。')}</div>
        ) : (
          <div className="topos-agent-claude-plugins-list">
            {installed.map((item) => {
              const busy = rowBusy[item.id]
              const error = rowError[item.id]
              const displayName = stripMarketplaceSuffix(item.id)
              return (
                <div key={item.id} className={`topos-agent-claude-plugins-row ${busy ? 'topos-agent-is-busy' : ''}`}>
                  <div className="topos-agent-claude-plugins-row-main">
                    <div className="topos-agent-claude-plugins-row-title">
                      {displayName}
                      {item.version !== 'unknown' && <span className="topos-agent-claude-plugins-row-version">v{item.version}</span>}
                      <span className="topos-agent-claude-plugins-row-scope">{item.scope}</span>
                    </div>
                    {error && <div className="topos-agent-claude-plugins-row-error">{error}</div>}
                  </div>
                  <div className="topos-agent-claude-plugins-row-actions">
                    <Switch
                      label={displayName}
                      checked={item.enabled}
                      disabled={!!busy}
                      onChange={(value) => handleToggleInstalled(item, value)}
                    />
                    <button
                      type="button"
                      className="topos-agent-button topos-agent-is-danger"
                      disabled={!!busy}
                      onClick={() => void handleUninstallInstalled(item)}
                    >
                      {t('chat.claudePlugins.uninstall', '卸载')}
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        )
      ) : (
        <div className="topos-agent-claude-plugins-browse">
          <div className="topos-agent-claude-plugins-search">
            <input
              type="text"
              value={searchQuery}
              placeholder={t('chat.claudePlugins.searchPlaceholder', '搜索插件…')}
              onChange={(event) => setSearchQuery(event.target.value)}
            />
          </div>
          {filteredAvailable.length === 0 ? (
            <div className="topos-agent-claude-plugins-empty">{t('chat.claudePlugins.browseEmpty', '没有找到匹配的插件。')}</div>
          ) : (
            <div className="topos-agent-claude-plugins-list">
              {filteredAvailable.map((item) => {
                const key = availablePluginKey(item)
                const busy = rowBusy[key]
                const error = rowError[key]
                const alreadyInstalled = isAvailablePluginInstalled(item)
                const scope = installScopeByKey[key] ?? 'user'
                return (
                  <div key={key} className={`topos-agent-claude-plugins-row ${busy ? 'topos-agent-is-busy' : ''}`}>
                    <div className="topos-agent-claude-plugins-row-main">
                      <div className="topos-agent-claude-plugins-row-title">
                        {item.name}
                        <span className="topos-agent-claude-plugins-row-scope">{item.marketplaceName}</span>
                        {alreadyInstalled && (
                          <span className="topos-agent-claude-plugins-row-installed-badge">
                            {t('chat.claudePlugins.installedBadge', '已安装')}
                          </span>
                        )}
                      </div>
                      {item.description && <div className="topos-agent-claude-plugins-row-desc">{item.description}</div>}
                      {item.installCount !== undefined && (
                        <div className="topos-agent-claude-plugins-row-meta">
                          {t('chat.claudePlugins.installCount', '{count} 次安装').replace('{count}', String(item.installCount))}
                        </div>
                      )}
                      {error && <div className="topos-agent-claude-plugins-row-error">{error}</div>}
                    </div>
                    <div className="topos-agent-claude-plugins-row-actions">
                      <select
                        className="topos-agent-select"
                        aria-label={t('chat.claudePlugins.scope', 'Install for')}
                        value={scope}
                        disabled={!!busy || alreadyInstalled}
                        onChange={({ target: { value } }) =>
                          setInstallScopeByKey((prev) => ({
                            ...prev,
                            [key]: value as ClaudePluginScope,
                          }))
                        }
                      >
                        {Object.entries(scopeOptions).map(([id, label]) => (
                          <option key={id} value={id}>
                            {label}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className="topos-agent-button topos-agent-is-primary"
                        disabled={!!busy || alreadyInstalled}
                        onClick={() => handleInstallAvailable(item)}
                      >
                        {t('chat.claudePlugins.install', '安装')}
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
