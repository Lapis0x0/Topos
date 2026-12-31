import type { Context } from '@topos/cordis'
import { parseAddress, type Descriptor } from '@topos/core/client'
import { agentMessages } from '../i18n/index.ts'
import { chatIconPath } from '../platform/icon-paths.ts'
import { chatAddress, ChatPage, CHAT_TYPE } from './ChatPage.tsx'
import { Agent } from './service.ts'

export { Agent } from './service.ts'

const icon = { path: chatIconPath('message-square')! }

const isChat = (address: string) => {
  const target = parseAddress(address)
  return target.scheme === 'topos' && target.type === CHAT_TYPE
}

/** Bring the chat into sight: the window there is, else a new one in the right dock. */
export function openChat({ workspace }: Context): void {
  const open = workspace.findTab(isChat)
  if (open) return workspace.showTab(open.id)
  workspace.move(workspace.open(chatAddress(), { newTab: true }), { kind: 'edge', edge: 'right' })
}

/** The chat window, how it is described, and the way to it. */
export function agentView(ctx: Context) {
  const t = (key: string) => ctx.i18n.t(`agent.${key}`)
  const { conversations } = ctx.agent.connection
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
  ctx.actions.register({
    id: 'agent.open',
    title: () => t('command.open'),
    icon,
    group: 'open',
    ribbon: true,
    run: () => openChat(ctx),
  })
}
agentView.inject = ['agent', 'actions', 'addresses', 'config', 'i18n', 'views', 'workspace']

/** The agent package's client side: the `ctx.agent` service, the chat window and the way to it. */
export function agentClient(ctx: Context) {
  ctx.inject(['i18n'], (inner) => void inner.i18n.define(agentMessages))
  ctx.use(Agent)
  ctx.use(agentView)
}
