import { Service, type Context } from '@topos/cordis'
import { connectApp, type App } from '../platform/app.ts'
import type { Modals } from '../platform/modals.ts'
import { AgentConnection } from './connection.ts'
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
    'vault',
    'views',
    'workspace',
  ]

  readonly connection: AgentConnection
  readonly createApp: (modals?: Modals) => App

  constructor(ctx: Context) {
    super(ctx, 'agent')
    this.connection = new AgentConnection(ctx, (updater) => updateSettings(ctx, updater))
    this.createApp = createApp(ctx, this.connection)
    ctx.effect(() => connectApp(this.createApp()), 'agent.app')
  }
}
