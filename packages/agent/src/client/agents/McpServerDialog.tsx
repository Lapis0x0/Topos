import { useState } from 'react'
import type { Context } from '@topos/cordis'
import { SettingRow, useT } from '@topos/core/client'
import { Button, Dialog, IconButton, SegmentedControl, TextField } from '@topos/ui'
import { McpConfigError, type McpConnection, type McpServer, readConnection, readMcpJson } from '../../core/mcp/servers.ts'
import { Select, TextArea } from './parts.tsx'
import { failure } from './state.ts'

const TRANSPORTS = ['stdio', 'http', 'sse', 'ws'] as const

/** A server as the form has it: text as it is being typed. */
interface Form {
  transport: McpConnection['transport']
  command: string
  args: string
  cwd: string
  url: string
  /** Environment variables or headers. */
  env: Pair[]
  headers: Pair[]
}

type Pair = [name: string, value: string]

const toForm = (connection?: McpConnection): Form => ({
  transport: 'stdio',
  command: '',
  cwd: '',
  url: '',
  ...connection,
  args: connection?.transport === 'stdio' ? (connection.args ?? []).join('\n') : '',
  env: connection?.transport === 'stdio' ? Object.entries(connection.env ?? {}) : [],
  headers: connection && 'headers' in connection ? Object.entries(connection.headers ?? {}) : [],
})

const fromPairs = (pairs: readonly Pair[]) =>
  Object.fromEntries(pairs.flatMap(([name, value]) => (name.trim() ? [[name.trim(), value]] : [])))

/** What the form says, as JSON would say it. */
const toFields = ({ transport, command, args, cwd, url, env, headers }: Form): Record<string, unknown> =>
  transport === 'stdio'
    ? { transport, command, args: args.split('\n').filter((arg) => arg.trim()), cwd, env: fromPairs(env) }
    : { transport, url, headers: fromPairs(headers) }

/** Add an MCP server or change one, in a form or as the JSON its documentation gives. */
export function McpServerDialog({ ctx, server, onClose }: { ctx: Context; server: McpServer | null; onClose(): void }) {
  const t = useT(ctx)
  const [name, setName] = useState(server?.name ?? '')
  const [mode, setMode] = useState<'form' | 'json'>('form')
  const [form, setForm] = useState(() => toForm(server?.connection))
  const [json, setJson] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const change = (patch: Partial<Form>) => {
    setError(null)
    setForm((current) => ({ ...current, ...patch }))
  }

  const read = (): { name?: string; connection: McpConnection } | null => {
    try {
      return mode === 'json' ? readMcpJson(JSON.parse(json), name.trim()) : { connection: readConnection(toFields(form)) }
    } catch (problem) {
      setError(t(`agent.mcp.error.${problem instanceof McpConfigError ? problem.code : 'json'}`))
      return null
    }
  }

  const switchTo = (next: 'form' | 'json') => {
    setError(null)
    if (next === 'json') {
      // what is not complete yet is shown as it is
      const { transport, ...fields } = toFields(form)
      const given = Object.entries(fields).filter(([, value]) => value && Object.keys(value).length > 0)
      setJson(JSON.stringify({ transport, ...Object.fromEntries(given) }, null, 2))
    } else {
      const given = read()
      if (!given) return
      setForm(toForm(given.connection))
      if (!name.trim() && given.name) setName(given.name)
    }
    setMode(next)
  }

  const save = async () => {
    const given = read()
    if (!given) return
    const called = name.trim() || given.name
    if (!called) return setError(t('agent.mcp.error.name'))
    setSaving(true)
    const next: McpServer = { name: called, enabled: server?.enabled ?? true, connection: given.connection }
    const problem = await failure(ctx.agent.connection.api.saveMcpServer(server?.name ?? null, next))
    if (problem === null) return onClose()
    setError(problem)
    setSaving(false)
  }

  return (
    <Dialog
      width="wide"
      title={server ? t('agent.mcp.edit', { name: server.name }) : t('agent.mcp.add')}
      onClose={onClose}
      actions={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('agent.assistants.cancel')}
          </Button>
          <Button variant="primary" disabled={saving} onClick={() => void save()}>
            {t('agent.assistants.save')}
          </Button>
        </>
      }
    >
      <SegmentedControl
        label={t('agent.mcp.editor')}
        value={mode}
        options={[
          { value: 'form', label: t('agent.mcp.form') },
          { value: 'json', label: 'JSON' },
        ]}
        onChange={switchTo}
      />
      <SettingRow label={t('agent.mcp.name')} description={t('agent.mcp.nameDescription')}>
        <TextField label={t('agent.mcp.name')} showLabel={false} placeholder="github" value={name} onChange={setName} />
      </SettingRow>
      {mode === 'json' ? (
        <TextArea
          label={t('agent.mcp.json')}
          description={t('agent.mcp.jsonDescription')}
          mono
          rows={12}
          value={json}
          onChange={(text) => {
            setError(null)
            setJson(text)
          }}
        />
      ) : (
        <>
          <SettingRow label={t('agent.mcp.transport')}>
            <Select
              label={t('agent.mcp.transport')}
              value={form.transport}
              options={TRANSPORTS.map((value) => ({
                value,
                label: t(`agent.mcp.transport.${value}`),
                group: t(value === 'stdio' ? 'agent.mcp.local' : 'agent.mcp.remote'),
              }))}
              onChange={(transport) => change({ transport: transport as Form['transport'] })}
            />
          </SettingRow>
          {form.transport === 'stdio' ? (
            <>
              <SettingRow label={t('agent.mcp.command')} description={t('agent.mcp.commandDescription')}>
                <TextField
                  label={t('agent.mcp.command')}
                  showLabel={false}
                  placeholder="npx"
                  spellCheck={false}
                  value={form.command}
                  onChange={(command) => change({ command })}
                />
              </SettingRow>
              <TextArea
                label={t('agent.mcp.args')}
                description={t('agent.mcp.argsDescription')}
                mono
                rows={3}
                placeholder={'-y\n@modelcontextprotocol/server-github'}
                value={form.args}
                onChange={(args) => change({ args })}
              />
              <SettingRow label={t('agent.mcp.cwd')} description={t('agent.mcp.cwdDescription')}>
                <TextField
                  label={t('agent.mcp.cwd')}
                  showLabel={false}
                  spellCheck={false}
                  value={form.cwd}
                  onChange={(cwd) => change({ cwd })}
                />
              </SettingRow>
              <Pairs ctx={ctx} kind="env" pairs={form.env} onChange={(env) => change({ env })} />
            </>
          ) : (
            <>
              <SettingRow label={t('agent.mcp.url')}>
                <TextField
                  label={t('agent.mcp.url')}
                  showLabel={false}
                  placeholder={form.transport === 'ws' ? 'wss://example.com/mcp' : 'https://example.com/mcp'}
                  spellCheck={false}
                  value={form.url}
                  onChange={(url) => change({ url })}
                />
              </SettingRow>
              {form.transport !== 'ws' && (
                <Pairs ctx={ctx} kind="headers" pairs={form.headers} onChange={(headers) => change({ headers })} />
              )}
            </>
          )}
        </>
      )}
      {error && (
        <p className="topos-field-note" data-tone="danger" role="alert">
          {error}
        </p>
      )}
    </Dialog>
  )
}

/** Names and values that are kept on the host: a value there is shows as dots. */
function Pairs({
  ctx,
  kind,
  pairs,
  onChange,
}: {
  ctx: Context
  kind: 'env' | 'headers'
  pairs: readonly Pair[]
  onChange(pairs: Pair[]): void
}) {
  const t = useT(ctx)
  const set = (index: number, next: Pair) => onChange(pairs.map((pair, at) => (at === index ? next : pair)))
  return (
    <>
      <SettingRow label={t(`agent.mcp.${kind}`)} description={t(`agent.mcp.${kind}Description`)}>
        <Button size="sm" icon="plus" onClick={() => onChange([...pairs, ['', '']])}>
          {t(`agent.mcp.${kind}Add`)}
        </Button>
      </SettingRow>
      {pairs.map(([name, value], index) => (
        <div key={index} className="topos-agents-pair">
          <TextField
            label={t('agent.mcp.pairName')}
            showLabel={false}
            placeholder={t('agent.mcp.pairName')}
            spellCheck={false}
            value={name}
            onChange={(next) => set(index, [next, value])}
          />
          <TextField
            label={t('agent.mcp.pairValue')}
            showLabel={false}
            placeholder={t('agent.mcp.pairValue')}
            spellCheck={false}
            autoComplete="off"
            value={value}
            onFocus={(event) => event.target.select()}
            onChange={(next) => set(index, [name, next])}
          />
          <IconButton
            icon="trash"
            size="sm"
            label={t('agent.mcp.pairRemove', { name })}
            onClick={() => onChange(pairs.filter((_, at) => at !== index))}
          />
        </div>
      ))}
    </>
  )
}
