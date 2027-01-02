import type { Context } from '@topos/cordis'

/** What the chat takes from elsewhere. It is there only while its plugin is on. */
export interface Composer {
  compose(draft: {
    text?: string
    selection?: { path: string; content: string; startLine: number; endLine: number }
    send?: boolean
    newConversation?: boolean
  }): void
}

export function composerOf(ctx: Context): Composer | undefined {
  const agent = ctx.get('agent', false) as Partial<Composer> | undefined
  return agent?.compose ? (agent as Composer) : undefined
}
