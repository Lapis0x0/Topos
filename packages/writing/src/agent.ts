import type { Agent } from '@topos/agent/client'
import type { Context } from '@topos/cordis'

/** The chat and Topos's own agent. They are there only while their plugin is on. */
export const agentOf = (ctx: Context) => ctx.get('agent', false) as Pick<Agent, 'compose' | 'embed'> | undefined
