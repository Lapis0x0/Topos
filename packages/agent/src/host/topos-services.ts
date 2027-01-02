import type { Context } from '@topos/cordis'
import type {} from '@topos/core/host'
import { createModels } from '@earendil-works/pi-ai'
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
  const models: HostModels = (ctx.get('models' as never, false) as HostModels | undefined) ?? { pi: createModels(), resolve: () => null }
  return {
    fs: ctx.fs,
    models,
    settings: () => readAssistantSettings(ctx),
    tools: async () => [...appTools(ctx, vault), ...webTools(await local.webSearch()), ...(await mcp.tools())],
    mcp,
  }
}

export async function readAssistantSettings({ fs }: Context): Promise<AssistantSettings> {
  const path = `.topos/config/${ASSISTANTS_CONFIG}.json`
  const kept = (await fs.stat(path)) ? (JSON.parse(new TextDecoder().decode(await fs.read(path))) as Partial<AssistantSettings>) : {}
  return { ...DEFAULT_ASSISTANT_SETTINGS, ...kept }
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
