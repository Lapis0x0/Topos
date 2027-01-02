import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import type { Context } from '@topos/cordis'
import { useObservable, useT } from '@topos/core/client'
import { isEnabled, modelName, MODELS_CONFIG, readModelsConfig } from '@topos/models/shared'
import { BUILTIN_TOOLS } from '../../core/assistants/tools.ts'
import type { AssistantSettings } from '../../core/assistants/types.ts'
import { OWN_TOOLS } from '../../core/cli-runtime/own-tools.ts'
import type { CliRuntimeSkill } from '../../core/cli-runtime/types.ts'
import type { McpServerState } from '../../core/mcp/servers.ts'
import type { AgentEvents } from '../../shared/remote.ts'
import { assistantSettings, updateAssistantSettings } from '../assistants.ts'

/** The settings of Topos's own agent, and the way to change them. */
export function useAssistantSettings(ctx: Context) {
  const store = useMemo(() => assistantSettings(ctx), [ctx])
  const settings = useSyncExternalStore(store.subscribe, store.getSnapshot)
  const update = (updater: (current: AssistantSettings) => AssistantSettings) => attempt(ctx, updateAssistantSettings(ctx, updater))
  return [settings, update] as const
}

/** Do what a control asks for, and say so when it fails. */
export async function attempt(ctx: Context, work: Promise<unknown>): Promise<boolean> {
  const message = await failure(work)
  if (message !== null) ctx.notifications.show({ message, tone: 'danger' })
  return message === null
}

/** Why `work` failed, `null` when it did not: for a dialog that says it itself. */
export const failure = (work: Promise<unknown>): Promise<string | null> =>
  work.then(
    () => null,
    (error: unknown) => (error instanceof Error ? error.message : String(error)),
  )

/** What the host knows: asked at once and after `topic`, `null` until it came. */
function useHost<T>(ctx: Context, ask: () => Promise<T>, topic?: keyof AgentEvents & string, again?: unknown): T | null {
  const [value, setValue] = useState<T | null>(null)
  useEffect(() => {
    let gone = false
    const load = () =>
      void ask().then(
        (next) => gone || setValue(next),
        (error: unknown) => ctx.logger('agent').warn(error),
      )
    load()
    const stops = [ctx.agent.connection.onReconnect(load), ...(topic ? [ctx.agent.connection.subscribe(topic, load)] : [])]
    return () => {
      gone = true
      for (const stop of stops) stop()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `ask` is the same question every time
  }, [ctx, topic, again])
  return value
}

export const useMcpServers = (ctx: Context): readonly McpServerState[] | null =>
  useHost(ctx, () => ctx.agent.connection.api.mcpServers(), 'agent/mcp')

/** The vault's skills; read again whenever a file came, went or changed. */
export function useSkills(ctx: Context): readonly CliRuntimeSkill[] | null {
  const entries = useObservable(ctx.vault.entries)
  return useHost(ctx, () => ctx.agent.connection.api.skills(), undefined, entries)
}

export interface ToolRow {
  /** What `disabledTools` knows it by. */
  id: string
  label: string
  description: string
}

export interface ToolGroup {
  key: string
  title: string
  tools: ToolRow[]
}

/** Every tool there is, in the groups the settings show them in. */
export function useToolGroups(ctx: Context, servers: readonly McpServerState[] | null): ToolGroup[] {
  const t = useT(ctx)
  const tools = useHost(ctx, () => ctx.agent.connection.api.tools()) ?? OWN_TOOLS.list()
  const locale = useObservable(ctx.i18n.locale)
  const builtin = (['files', 'web', 'conversation'] as const).map((group) => ({
    key: group,
    title: t(`agent.assistants.toolGroup.${group}`),
    tools: BUILTIN_TOOLS.filter((tool) => tool.group === group).map(({ id }) => ({
      id,
      label: t(`agent.assistants.tool.${id}`),
      description: t(`agent.assistants.tool.${id}.description`),
    })),
  }))
  return [
    ...builtin,
    {
      key: 'vault',
      title: t('agent.assistants.toolGroup.vault'),
      tools: tools.map(({ name, title }) => ({ id: name, label: title[locale], description: '' })),
    },
    ...(servers ?? []).flatMap(({ server, tools: offered }) =>
      offered.length
        ? [
            {
              key: `mcp:${server.name}`,
              title: server.name,
              tools: offered.map(({ name, title, description }) => ({ id: name, label: title, description })),
            },
          ]
        : [],
    ),
  ]
}

/** The chat models that are switched on, by provider. */
export function useModelGroups(ctx: Context): { name: string; models: { id: string; name: string }[] }[] {
  const { providers, chatModels } = readModelsConfig(useObservable(ctx.config.values(MODELS_CONFIG)))
  return providers.flatMap(({ id, name }) => {
    const models = chatModels
      .filter((model) => model.providerId === id && isEnabled(model))
      .map((model) => ({ id: `${id}/${model.model}`, name: modelName(model) }))
    return models.length ? [{ name, models }] : []
  })
}

export const toggled = (list: readonly string[], item: string, present: boolean): string[] =>
  present ? [...list.filter((known) => known !== item), item] : list.filter((known) => known !== item)

/** Whether every word of `query` is somewhere in `texts`. */
export const matches = (query: string, ...texts: string[]): boolean => {
  const all = texts.join('\n').toLocaleLowerCase()
  return query
    .toLocaleLowerCase()
    .split(/\s+/)
    .every((word) => all.includes(word))
}
