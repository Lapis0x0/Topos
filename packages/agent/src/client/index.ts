import type { Context } from '@topos/cordis'
import { parseAddress, type Descriptor } from '@topos/core/client'
import { buildRunSummary } from '../core/agent/run-summary.ts'
import { agentMessages } from '../i18n/index.ts'
import { chatIconPath } from '../platform/icon-paths.ts'
import { AgentSettings } from './AgentSettings.tsx'
import { chatAddress, ChatPage, CHAT_TYPE } from './ChatPage.tsx'
import { ModelSettings } from './ModelSettings.tsx'
import { OtherSettings } from './OtherSettings.tsx'
import { Agent } from './service.ts'

export { Agent } from './service.ts'

const icon = { path: chatIconPath('message-square')! }

const isChat = (address: string) => {
  const target = parseAddress(address)
  return target.scheme === 'topos' && target.type === CHAT_TYPE
}

/** Narrower than this the title and what is under the input have no room. */
const DOCK_WIDTH = 360

/** Bring the chat into sight: the window there is, else a new one in the right dock., made wide enough for it. */
export function openChat({ workspace }: Context): void {
  const open = workspace.findTab(isChat)
  if (open) return workspace.showTab(open.id)
  workspace.move(workspace.open(chatAddress(), { newTab: true }), { kind: 'edge', edge: 'right' })
  if (workspace.layout.getSnapshot().docks.right.size < DOCK_WIDTH) workspace.setDock('right', { size: DOCK_WIDTH })
}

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
  ctx.settings.register({ id: 'ai', title: () => t('settings.title'), order: 50 })
  ctx.settings.register({ id: 'ai/agent', title: () => t('settings.tabs.agent'), component: AgentSettings, order: 10 })
  ctx.settings.register({ id: 'ai/others', title: () => t('settings.tabs.others'), component: OtherSettings, order: 100 })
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
agentView.inject = ['agent', 'actions', 'addresses', 'config', 'decorations', 'i18n', 'settings', 'views', 'workspace']

/** The tab about models on the page about AI. */
export function modelSettings(ctx: Context) {
  ctx.settings.register({ id: 'ai/models', title: () => ctx.i18n.t('agent.settings.tabs.models'), component: ModelSettings, order: 0 })
}
modelSettings.inject = ['config', 'i18n', 'models', 'notifications', 'remote', 'settings']

/** The agent package's client side: the `ctx.agent` service, the chat window and the way to it. */
export function agentClient(ctx: Context) {
  ctx.inject(['i18n'], (inner) => void inner.i18n.define(agentMessages))
  ctx.use(Agent)
  ctx.use(agentView)
  ctx.use(modelSettings)
}
