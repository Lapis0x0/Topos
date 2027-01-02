import { Service, type Context } from '@topos/cordis'
import { connectApp, type App } from '../platform/app.ts'
import type { Modals } from '../platform/modals.ts'
import type { ComposeDraft } from '../shared/compose.ts'
import { EmbeddedChat, type EmbeddedConversation } from './embedded.ts'
import { AgentConnection, Followed } from './connection.ts'
import { openChat } from './open-chat.ts'
import { createApp } from './platform/app.ts'
import { updateSettings } from './settings.ts'

declare module '@topos/cordis' {
  interface Context {
    agent: Agent
  }
}

/** What every chat view shares (`ctx.agent`): the line to the host, and the application as the chat sees it. */
export class Agent extends Service {
  static inject = [
    'actions',
    'config',
    'dialogs',
    'fs',
    'i18n',
    'markdown',
    'markdownFiles',
    'notifications',
    'pendingEdits',
    'remote',
    'settings',
    'vault',
    'views',
    'workspace',
  ]

  readonly connection: AgentConnection
  readonly createApp: (modals?: Modals) => App
  /** What `compose` was given and no chat window has taken yet. */
  readonly drafts = new Followed<readonly ComposeDraft[]>([])

  constructor(ctx: Context) {
    super(ctx, 'agent')
    this.connection = new AgentConnection(ctx, (updater) => updateSettings(ctx, updater))
    this.createApp = createApp(ctx, this.connection)
    ctx.effect(() => connectApp(this.createApp()), 'agent.app')
  }

  /** A new conversation with Topos's own agent, for a window of another plugin. */
  embed(): EmbeddedConversation {
    return new EmbeddedChat(this.ctx)
  }

  /** Bring the chat into sight with `draft` in its input box, after what is there, or send it. */
  compose(draft: ComposeDraft): void {
    openChat(this.ctx)
    this.drafts.set([...this.drafts.getSnapshot(), draft])
  }
}
