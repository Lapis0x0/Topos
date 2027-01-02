import { lazy } from 'react'
import type { Context } from '@topos/cordis'
import type { Descriptor, Translate } from '@topos/core/client'
import { buildRunSummary } from '../core/agent/run-summary.ts'
import { agentMessages } from '../i18n/index.ts'
import { agentNotifications } from './agent-notifications.ts'
import { ChatPage } from './ChatPage.tsx'
import { CHAT_TYPE, chatAddress, openChat } from './open-chat.ts'
import { Agent } from './service.ts'
import { agentItems, modelItems, otherItems } from './settings-items.ts'

const AgentSettings = lazy(async () => ({ default: (await import('./AgentSettings.tsx')).AgentSettings }))
const ModelSettings = lazy(async () => ({ default: (await import('./ModelSettings.tsx')).ModelSettings }))
const OtherSettings = lazy(async () => ({ default: (await import('./OtherSettings.tsx')).OtherSettings }))

export type { ComposeDraft } from '../shared/compose.ts'
export type { AgentMode, EmbeddedConversation, EmbeddedMessage } from './embedded.ts'
export { type ComposerExtraMode, ConversationComposer, type ConversationComposerProps } from './ConversationComposer.tsx'
export { ConversationTimeline } from './ConversationTimeline.tsx'
export { openChat } from './open-chat.ts'
export { Agent } from './service.ts'

/** YOLO's own: Lucide's orbit (ISC License). */
const icon = {
  path: 'M15 12a3 3 0 1 1-6 0a3 3 0 1 1 6 0zM21 5a2 2 0 1 1-4 0a2 2 0 1 1 4 0zM7 19a2 2 0 1 1-4 0a2 2 0 1 1 4 0zM10.4 21.9a10 10 0 0 0 9.941-15.416M13.5 2.1a10 10 0 0 0-9.841 15.416',
}

/** The name of a section, in the interface's language or the one asked for. */
const titled = (ctx: Context, key: string) => (t?: Translate) => (t ?? ((key) => ctx.i18n.t(key)))(`agent.settings.${key}`)

/** The chat window, how it is described, and the way to it. */
export function agentView(ctx: Context) {
  const t = (key: string) => ctx.i18n.t(`agent.${key}`)
  const { conversations, runs } = ctx.agent.connection
  ctx.agent.connection.followRuns()
  ctx.addresses.register({
    id: 'agent.chat',
    scheme: { type: CHAT_TYPE },
    describe: (address, emit) => {
      const id = address.scheme === 'topos' ? address.path : ''
      const update = () => {
        const title = id && conversations.getSnapshot()?.find((entry) => entry.id === id)?.title
        emit({ icon, title: title || t('chat.untitledConversation') } satisfies Descriptor)
      }
      update()
      const stops = [conversations.subscribe(update), ctx.i18n.version.subscribe(update)]
      return () => stops.forEach((stop) => stop())
    },
  })
  ctx.views.register({ id: 'agent.chat', title: () => t('view'), patterns: [{ topos: CHAT_TYPE }], scale: 'page', component: ChatPage })
  // the chat's button says that a conversation waits for the person, and nothing else: work goes on by itself
  ctx.decorations.register({
    id: 'agent.waiting',
    decorate: (address, emit) => {
      if (address.scheme !== 'topos' || address.type !== CHAT_TYPE || address.path) {
        emit([])
        return () => {}
      }
      const update = () => {
        const waiting = runs.getSnapshot().some((run) => buildRunSummary(run).isWaitingApproval)
        emit(waiting ? [{ kind: 'dot', color: 'orange', label: t('waiting') }] : [])
      }
      update()
      const stops = [runs.subscribe(update), ctx.i18n.version.subscribe(update)]
      return () => stops.forEach((stop) => stop())
    },
  })
  // one page for everything about AI; a feature of its own adds its tab as `ai/<name>`, as `modelSettings` does
  const title = (key: string) => titled(ctx, key)
  ctx.settings.register({ id: 'ai', title: title('title'), icon, order: 50 })
  ctx.settings.register({ id: 'ai/agent', title: title('tabs.agent'), component: AgentSettings, items: agentItems, order: 10 })
  ctx.settings.register({ id: 'ai/others', title: title('tabs.others'), component: OtherSettings, items: otherItems, order: 100 })
  ctx.actions.register({
    id: 'agent.open',
    title: () => t('command.open'),
    icon,
    group: 'open',
    ribbon: true,
    opens: chatAddress(),
    run: () => openChat(ctx),
  })
}
agentView.inject = [
  'agent',
  'actions',
  'addresses',
  'config',
  'decorations',
  'dialogs',
  'fs',
  'i18n',
  'notifications',
  'settings',
  'vault',
  'views',
  'workspace',
]

/** The tab about models on the page about AI. */
export function modelSettings(ctx: Context) {
  ctx.settings.register({ id: 'ai/models', title: titled(ctx, 'tabs.models'), component: ModelSettings, items: modelItems, order: 0 })
}
modelSettings.inject = ['config', 'i18n', 'models', 'notifications', 'remote', 'settings']

/** The agent package's client side: the `ctx.agent` service, the chat window and the way to it. */
export function agentClient(ctx: Context) {
  ctx.inject(['i18n'], (inner) => void inner.i18n.define(agentMessages))
  ctx.use(Agent)
  ctx.use(agentView)
  ctx.use(agentNotifications)
  ctx.use(modelSettings)
}
