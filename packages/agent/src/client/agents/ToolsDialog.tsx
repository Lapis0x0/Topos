import { useState } from 'react'
import type { Context } from '@topos/cordis'
import { useT } from '@topos/core/client'
import { Button, Dialog, IconButton, Switch } from '@topos/ui'
import type { McpServer, McpServerState } from '../../core/mcp/servers.ts'
import { chatIconPath } from '../../platform/icon-paths.ts'
import { McpServerDialog } from './McpServerDialog.tsx'
import { ListRow } from './parts.tsx'
import { attempt, toggled, useAssistantSettings, useMcpServers, useToolGroups } from './state.ts'
import { WebSearchDialog } from './WebSearchDialog.tsx'

type Open = { kind: 'web' } | { kind: 'server'; server: McpServer | null }

/** What the assistants can be given: the built-in tools, those of the app, and MCP servers with theirs. */
export function ToolsDialog({ ctx, onClose }: { ctx: Context; onClose(): void }) {
  const t = useT(ctx)
  const [{ disabledTools }, update] = useAssistantSettings(ctx)
  const servers = useMcpServers(ctx)
  const groups = useToolGroups(ctx, servers)
  const [open, setOpen] = useState<Open | null>(null)
  const toggle = (id: string, enabled: boolean) =>
    void update((current) => ({ ...current, disabledTools: toggled(current.disabledTools, id, !enabled) }))

  return (
    <Dialog
      width="wide"
      title={t('agent.assistants.manageTools')}
      onClose={onClose}
      actions={
        <Button variant="primary" onClick={onClose}>
          {t('agent.assistants.done')}
        </Button>
      }
    >
      <p className="topos-setting-description">{t('agent.assistants.toolsDescription')}</p>
      {groups
        .filter(({ key }) => !key.startsWith('mcp:'))
        .map(({ key, title, tools }) => (
          <section key={key}>
            <h4 className="topos-agents-capability-title">{title}</h4>
            <ul className="topos-agents-list">
              {tools.map(({ id, label, description }) => (
                <ListRow key={id} title={label} description={description}>
                  {id === 'web' && (
                    <IconButton icon="settings" size="sm" label={t('agent.webSearch.title')} onClick={() => setOpen({ kind: 'web' })} />
                  )}
                  <Switch label={label} checked={!disabledTools.includes(id)} onChange={(enabled) => toggle(id, enabled)} />
                </ListRow>
              ))}
            </ul>
          </section>
        ))}

      <section>
        <div className="topos-agents-heading-row">
          <h4 className="topos-agents-capability-title">{t('agent.mcp.title')}</h4>
          <Button size="sm" icon="plus" onClick={() => setOpen({ kind: 'server', server: null })}>
            {t('agent.mcp.add')}
          </Button>
        </div>
        <p className="topos-setting-description">{t('agent.mcp.description')}</p>
        <ul className="topos-agents-list">
          {servers?.map((state) => (
            <ServerRow
              key={state.server.name}
              ctx={ctx}
              state={state}
              disabledTools={disabledTools}
              onToggleTool={toggle}
              onEdit={() => setOpen({ kind: 'server', server: state.server })}
            />
          ))}
        </ul>
        {servers?.length === 0 && <p className="topos-agents-empty">{t('agent.mcp.none')}</p>}
      </section>

      {open?.kind === 'web' && <WebSearchDialog ctx={ctx} onClose={() => setOpen(null)} />}
      {open?.kind === 'server' && <McpServerDialog ctx={ctx} server={open.server} onClose={() => setOpen(null)} />}
    </Dialog>
  )
}

function ServerRow({
  ctx,
  state: { server, status, error, tools },
  disabledTools,
  onToggleTool,
  onEdit,
}: {
  ctx: Context
  state: McpServerState
  disabledTools: readonly string[]
  onToggleTool(id: string, enabled: boolean): void
  onEdit(): void
}) {
  const t = useT(ctx)
  const { api } = ctx.agent.connection
  const { name, enabled } = server
  const [expanded, setExpanded] = useState(false)
  const remove = async () => {
    const sure = await ctx.dialogs.confirm({
      title: t('agent.mcp.removeTitle', { name }),
      confirmLabel: t('agent.assistants.remove'),
      danger: true,
    })
    if (sure) await attempt(ctx, api.removeMcpServer(name))
  }
  const count = tools.filter(({ name }) => !disabledTools.includes(name)).length
  return (
    <>
      <ListRow
        title={name}
        tone={status === 'failed' ? 'danger' : undefined}
        note={
          status === 'failed'
            ? t('agent.mcp.failed', { error: error ?? '' })
            : status === 'connected'
              ? t('agent.mcp.connected', { count, total: tools.length })
              : t(`agent.mcp.${status}`)
        }
      >
        {enabled && status !== 'connecting' && (
          <IconButton
            icon={{ path: chatIconPath('refresh-cw')! }}
            size="sm"
            label={t('agent.mcp.reconnect', { name })}
            onClick={() => void attempt(ctx, api.reconnectMcpServer(name))}
          />
        )}
        {tools.length > 0 && (
          <IconButton
            icon={expanded ? 'chevronUp' : 'chevronDown'}
            size="sm"
            pressed={expanded}
            label={t('agent.mcp.showTools', { name })}
            onClick={() => setExpanded(!expanded)}
          />
        )}
        <IconButton icon="pencil" size="sm" label={t('agent.mcp.edit', { name })} onClick={onEdit} />
        <IconButton icon="trash" size="sm" label={t('agent.mcp.remove', { name })} onClick={() => void remove()} />
        <Switch label={name} checked={enabled} onChange={(on) => void attempt(ctx, api.toggleMcpServer(name, on))} />
      </ListRow>
      {expanded &&
        tools.map(({ name: id, title, description }) => (
          <ListRow key={id} title={title} description={description} leading={<span className="topos-agents-indent" />}>
            <Switch label={title} checked={!disabledTools.includes(id)} onChange={(on) => onToggleTool(id, on)} />
          </ListRow>
        ))}
    </>
  )
}
