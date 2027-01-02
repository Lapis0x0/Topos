import type { Context } from '@topos/cordis'
import type {} from '@topos/core/host'
import { hostModels, isEnabled, MODELS_CONFIG, readModelsConfig, refOf } from '@topos/models/host'
import { type AssistantSettings, ASSISTANTS_CONFIG, DEFAULT_ASSISTANT_SETTINGS } from '../core/assistants/types.ts'
import { changesFiles } from '../core/cli-runtime/own-tools.ts'
import type { HostModels } from './cli-runtime/topos/models.ts'
import type { ToposServices } from './cli-runtime/topos/ToposRuntime.ts'
import type { LocalSettings } from './local-settings.ts'
import type { McpServers } from './mcp-servers.ts'
import { inVault } from './tools/tool-box.ts'
import { webTools } from './web/web-tools.ts'
import { type ToposTool, textResult } from './cli-runtime/topos/tool.ts'

/** What the agent that comes with Topos finds in the app. */
export function toposServices(ctx: Context, vault: string, local: LocalSettings, mcp: McpServers): ToposServices {
  const models: HostModels = {
    pi: hostModels(ctx).pi,
    // any question about a provider waits for the settings; there is none of this name
    settled: async () => void (await hostModels(ctx).endpoint('')),
    resolve: (slot) => ctx.models.resolve(slot),
    chosen: async () =>
      readModelsConfig(await readConfig(ctx, MODELS_CONFIG))
        .chatModels.filter(isEnabled)
        .map(refOf),
  }
  return {
    fs: ctx.fs,
    models,
    settings: () => readAssistantSettings(ctx),
    tools: async () => [...appTools(ctx, vault), ...webTools(await local.webSearch(), ctx.net.fetch), ...(await mcp.tools())],
    mcp,
  }
}

export const readAssistantSettings = async (ctx: Context): Promise<AssistantSettings> => ({
  ...DEFAULT_ASSISTANT_SETTINGS,
  ...(await readConfig(ctx, ASSISTANTS_CONFIG)),
})

/** What the vault keeps of a part of the settings. */
async function readConfig({ fs }: Context, name: string): Promise<Record<string, unknown>> {
  const path = `.topos/config/${name}.json`
  return (await fs.stat(path)) ? (JSON.parse(new TextDecoder().decode(await fs.read(path))) as Record<string, unknown>) : {}
}

/** The tools of `ctx.agentTools`, those the CLIs get too. */
const appTools = ({ agentTools }: Context, vault: string): ToposTool[] =>
  agentTools.list().map((tool) => ({
    name: tool.name,
    description: tool.description,
    parameters: tool.input,
    ...(changesFiles(tool.kind) ? {} : { onlyLooks: true as const }),
    async run(input) {
      const { text, isError, edits = [] } = await tool.run(inVault(vault, input))
      const details = { edits: edits.map(({ path, before, after }) => ({ path, beforeContent: before, afterContent: after })) }
      return { ...textResult(text, details), ...(isError ? { isError } : {}) }
    },
  }))
