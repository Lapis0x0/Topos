import type { Context } from '@topos/cordis'
import { dirname, parseAddress } from '@topos/core/client'
import { whiteboardMessages } from '../i18n/index.ts'
import { createWhiteboard } from '../stores/createWhiteboard.ts'
import { BoardPage } from './BoardPage.tsx'
import { Whiteboard } from './service.ts'

export { Whiteboard } from './service.ts'

const BOARD = [{ file: ['yoloboard'] }] as const

/** The `.yoloboard` page, how boards are described, and what can be done with them. */
export function whiteboardView(ctx: Context) {
  const t = (key: string) => ctx.i18n.t(`whiteboard.${key}`)
  ctx.addresses.registerFileType({ id: 'whiteboard', extensions: ['yoloboard'], icon: 'board', hideExtension: true })
  ctx.views.register({ id: 'whiteboard.page', title: () => t('module.name'), patterns: BOARD, scale: 'page', component: BoardPage })
  const { host } = ctx.whiteboard
  ctx.actions.register({
    id: 'whiteboard.new',
    title: () => t('command.newWhiteboard'),
    icon: 'board',
    group: 'edit',
    run: () => {
      const current = ctx.workspace.current()?.address
      const target = current === undefined ? undefined : parseAddress(current)
      return createWhiteboard(host, target?.scheme === 'path' && !target.folder ? dirname(target.path) : '')
    },
  })
  ctx.actions.register({
    id: 'whiteboard.newHere',
    title: () => t('menu.newWhiteboard'),
    icon: 'board',
    group: 'edit',
    patterns: [{ folder: true }],
    run: ({ targets }) => {
      const target = parseAddress(targets[0]!)
      return createWhiteboard(host, target.scheme === 'path' ? target.path : '')
    },
  })
}
whiteboardView.inject = ['actions', 'addresses', 'i18n', 'views', 'whiteboard', 'workspace', 'vault', 'fs', 'remote']

/** The whiteboard package's client side: the `ctx.whiteboard` service, the board page and its actions. */
export function whiteboardClient(ctx: Context) {
  ctx.inject(['i18n'], (inner) => void inner.i18n.define(whiteboardMessages))
  ctx.use(Whiteboard)
  ctx.use(whiteboardView)
}
