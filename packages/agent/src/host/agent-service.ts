import { isAbsolute } from 'node:path'
import { basename } from 'node:path'
import type { Context } from '@topos/cordis'
import { MODELS_CONFIG } from '@topos/models/host'
import type { CliHost, RecordedEdit } from '../core/cli-runtime/cli-host.ts'
import type { CliConversationRunSummary } from '../core/cli-runtime/conversation.ts'
import type { CliRuntimeId } from '../core/cli-runtime/types.ts'
import type { AgentRemoteApi, CliInstallation } from '../shared/remote.ts'
import { createCliRuntimeCoordinator } from './cli-runtime/coordinator.ts'
import { agentFiles } from './agent-files.ts'
import { ConversationHandles } from './conversation-handles.ts'
import { ConversationStore } from './conversation-store.ts'
import { exportToNote } from './export.ts'
import { runNotices } from './run-notices.ts'
import { generateTitle } from './title.ts'
import { UnreportedEdits } from './unreported-edits.ts'
import { createToposRuntimeFactory } from './cli-runtime/topos/factory.ts'
import { loadSkills } from './cli-runtime/topos/skills.ts'
import type { AgentHostConfig } from './index.ts'
import { LocalSettings, maskWebSearch } from './local-settings.ts'
import { McpServers } from './mcp-servers.ts'
import { toposServices } from './topos-services.ts'
import { ToolBox } from './tools/tool-box.ts'
import { findInstallations } from './installations.ts'

const CONVERSATION = 'agent/conversation/'
const SUBAGENT = 'agent/subagent/'

/** The runtimes, the list of conversations and what the views hold, as clients call them. */
export async function createAgentService(
  ctx: Context,
  { vault: vaultPath, data }: AgentHostConfig,
): Promise<{ api: AgentRemoteApi; dispose(): Promise<void> }> {
  const files = agentFiles(ctx.fs, '.topos/agent')
  // paths hold for this machine alone, and the cache is what stays on it
  const local = agentFiles(ctx.fs, '.topos/cache/agent')
  const cliPaths = new Map(Object.entries(((await local.read('cli-paths.json')) ?? {}) as Partial<Record<CliRuntimeId, string>>))
  let installations: Promise<CliInstallation[]> | null = null
  const look = () => (installations ??= findInstallations((id) => cliPaths.get(id)))

  // a file the agent made has nothing of the person's in it to compare with
  const recordEdit = async ({ path, beforeContent, afterContent }: RecordedEdit) => {
    if (beforeContent !== null && !isAbsolute(path)) await ctx.agentEdits.record(path, beforeContent, afterContent)
  }
  const edits = new UnreportedEdits(ctx, recordEdit)
  const tools = new ToolBox(ctx, vaultPath, recordEdit)
  const host: CliHost = {
    vaultPath,
    files,
    getCliPath: (runtimeId) => cliPaths.get(runtimeId),
    recordEdit,
    tools,
    followRuntime: (runtime) => edits.follow(runtime),
  }
  const settings = new LocalSettings(data, vaultPath)
  const mcp = new McpServers(
    settings,
    vaultPath,
    ctx.net.fetch,
    () => void mcp.states().then((states) => ctx.rpc.publish('agent/mcp', states)),
  )
  const coordinator = await createCliRuntimeCoordinator({
    host,
    topos: createToposRuntimeFactory(toposServices(ctx, vaultPath, settings, mcp)),
  })
  const scope = coordinator.createScope()
  const handles = new ConversationHandles(coordinator, (id, patch) => ctx.rpc.publish(`${CONVERSATION}${id}`, patch))
  const conversations = new ConversationStore(files, (entries) => ctx.rpc.publish('agent/conversations', entries))
  const { chatRuntimeActions: actions, sessionService: records } = scope

  const claudePlugins = () => import('./cli-runtime/claude/plugin-cli.ts')
  let runs: CliConversationRunSummary[] = []
  const notices = runNotices((id) => coordinator.getRunState(id))
  const models = () => [...scope.getModelCatalogSnapshot()]
  const watches = new Map<string, Promise<() => void>>()
  const stops = [
    coordinator.subscribeToRunSummaries((summaries) => {
      runs = [...summaries.values()]
      ctx.rpc.publish('agent/runs', runs)
      for (const notice of notices(runs)) ctx.rpc.publish('agent/notice', notice)
    }),
    scope.subscribeToModelCatalog(() => ctx.rpc.publish('agent/models', models())),
    ctx.on('fs/changed', async (changes) => {
      if (!changes.some(({ path }) => path === `.topos/config/${MODELS_CONFIG}.json`)) return
      await scope.warmModelCatalog('topos')
    }),
    ctx.on('rpc/unwatched', (topic) => {
      if (topic.startsWith(CONVERSATION)) handles.unwatched(topic.slice(CONVERSATION.length))
      if (!topic.startsWith(SUBAGENT)) return
      const watch = topic.slice(SUBAGENT.length)
      void watches.get(watch)?.then((stop) => stop())
      watches.delete(watch)
    }),
  ]

  const api: AgentRemoteApi = {
    open: async (handle, target) => handles.open(handle, target),
    current: async (handle) => handles.current(handle),
    close: async (handle) => handles.close(handle),
    call: (handle, method, args) => handles.call(handle, method, args),

    approve: (conversation, toolCallId, allowForConversation) => actions.approveTool({ conversation, toolCallId, allowForConversation }),
    reject: (conversation, toolCallId) => actions.rejectTool({ conversation, toolCallId }),
    answer: (conversation, toolCallId, payload) =>
      payload === null
        ? actions.cancelQuestion({ conversation, toolCallId })
        : actions.answerQuestion({ conversation, toolCallId, payload }),
    cancelRun: (ref) => actions.cancelRun(ref),
    readSubagent: async (ref) => (await actions.readSubagent?.(ref)) ?? [],
    async watchSubagent(watch, ref) {
      const started = actions.watchSubagent!(ref, (messages) => ctx.rpc.publish(`${SUBAGENT}${watch}`, messages))
      watches.set(watch, started)
      await started
    },

    getRememberedConfiguration: (ref) => records.getRememberedConfiguration(ref),
    rememberConfiguration: (ref, configuration) => records.rememberConfiguration(ref, configuration),
    recordOpenedSession: (ref) => records.recordOpenedSession(ref),
    recordUserDisplay: (ref, content, message, configuration) => records.recordUserDisplay(ref, content, message, configuration),
    rebindOverlay: (previous, next, dropped) => records.rebindOverlay(previous, next, dropped),

    models: async () => models(),
    warmModels: (runtimeId) => scope.warmModelCatalog(runtimeId),
    warmRuntime: (runtimeId) => scope.warmConversationRuntime(runtimeId),
    defaultConfiguration: (runtimeId) =>
      scope.resolveRuntime(runtimeId).getConfiguration(scope.getModelCatalogSnapshot().get(runtimeId) ?? []),
    async setSessionTitle(ref, title) {
      await scope.resolveRuntime(ref.runtimeId).setSessionTitle?.(ref, title)
    },
    hermesProfiles: () => scope.listHermesProfiles(),
    runs: async () => runs,

    tools: async () => ctx.agentTools.list().map(({ name, title, kind }) => ({ name, title, kind })),

    skills: async () => (await loadSkills(ctx.fs)).map(({ name, description, path }) => ({ name, description, path })),
    mcpServers: () => mcp.states(),
    saveMcpServer: (previous, server) => mcp.save(previous, server),
    removeMcpServer: (name) => mcp.remove(name),
    toggleMcpServer: (name, enabled) => mcp.toggle(name, enabled),
    reconnectMcpServer: (name) => mcp.reconnect(name),
    webSearch: async () => maskWebSearch(await settings.webSearch()),
    async saveWebSearch(next) {
      await settings.saveWebSearch(next)
      return maskWebSearch(await settings.webSearch())
    },

    claudePlugins: async () => (await claudePlugins()).listPlugins({ configuredCliPath: cliPaths.get('claude-code') }),
    changeClaudePlugin: async (change) => (await claudePlugins()).changePlugin(change, { configuredCliPath: cliPaths.get('claude-code') }),

    installations(again) {
      if (again) installations = null
      return look()
    },
    async setCliPath(runtimeId, path) {
      if (path.trim()) cliPaths.set(runtimeId, path.trim())
      else cliPaths.delete(runtimeId)
      await local.write('cli-paths.json', Object.fromEntries(cliPaths))
      installations = null
      return look()
    },

    vault: async () => ({ name: basename(vaultPath), path: vaultPath }),

    conversations: () => conversations.list(),
    putConversation: (entry) => conversations.put(entry),
    patchConversations: (patches) => conversations.patch(patches),
    removeConversations: (ids) => conversations.remove(ids),

    async generateTitle(conversationId, { input, prompt, expected }) {
      try {
        const title = await generateTitle(ctx.models, input, prompt)
        if (!title || !(await conversations.retitle(conversationId, expected, title))) return
        const ref = (await conversations.get(conversationId))!.cliSession
        await scope.resolveRuntime(ref.runtimeId).setSessionTitle?.(ref, title)
      } catch (error) {
        // the conversation keeps the name it has
        ctx.logger('agent').warn(error)
      }
    },
    async exportConversation(conversationId, options) {
      const entry = await conversations.get(conversationId)
      if (!entry) throw new Error('This conversation is no longer there.')
      const reading = coordinator.createScope()
      try {
        const ref = entry.cliSession
        const controller = reading.selectConversationSession(ref)
        if (controller.getSnapshot().messages.length === 0) {
          await controller.hydrateSession(ref, (messages) => reading.sessionService.restoreSessionOverlay(ref, messages))
        }
        const { messages, error } = controller.getSnapshot()
        if (messages.length === 0) throw new Error(error ?? 'There is nothing in this conversation.')
        return await exportToNote(ctx.fs, entry, messages, options)
      } finally {
        await reading.dispose()
      }
    },
  }

  return {
    api,
    async dispose() {
      for (const stop of stops) stop()
      handles.dispose()
      await scope.dispose()
      await coordinator.dispose()
      await mcp.dispose()
      await tools.dispose()
    },
  }
}
