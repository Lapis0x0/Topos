import type { Agent } from '@topos/agent/client'
import type { Context } from '@topos/cordis'

/** The chat, which takes text and selections from elsewhere. It is there only while its plugin is on. */
export const composerOf = (ctx: Context) => ctx.get('agent', false) as Pick<Agent, 'compose'> | undefined
