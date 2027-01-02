import type { Context } from '@topos/cordis'
import { parseAddress, toposAddress } from '@topos/core/client'

export const CHAT_TYPE = 'chat'

export const chatAddress = (conversationId?: string) => toposAddress(CHAT_TYPE, conversationId ?? '')

const isChat = (address: string) => {
  const target = parseAddress(address)
  return target.scheme === 'topos' && target.type === CHAT_TYPE
}

/** Narrower than this the title and what is under the input have no room. */
const DOCK_WIDTH = 360

/** Bring the chat into sight: the window there is, else a new one in the right dock, made wide enough for it. */
export function openChat({ workspace }: Context): void {
  const open = workspace.findTab(isChat)
  if (open) return workspace.showTab(open.id)
  workspace.move(workspace.open(chatAddress(), { newTab: true }), { kind: 'edge', edge: 'right' })
  if (workspace.layout.getSnapshot().docks.right.size < DOCK_WIDTH) workspace.setDock('right', { size: DOCK_WIDTH })
}
