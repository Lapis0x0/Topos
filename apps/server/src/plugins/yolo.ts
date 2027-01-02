import { agentHost } from '@topos/agent/host'
import type { Context } from '@topos/cordis'
import { knowledgeHost } from '@topos/knowledge/host'
import { modelsHost } from '@topos/models/host'

/** YOLO on the host: the models, the agents and the knowledge bases, switched as one. */
export function yoloHost(ctx: Context, local: { vault: string; data: string }) {
  ctx.use(modelsHost, local)
  ctx.use(agentHost, local)
  ctx.use(knowledgeHost, local)
}
