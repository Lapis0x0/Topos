import { lazy } from 'react'
import type { Context } from '@topos/cordis'
import { dirname, parseAddress } from '@topos/core/client'
import { whiteboardMessages } from '../i18n/index.ts'
import { createWhiteboard } from '../stores/createWhiteboard.ts'
import { exportAnnotatedPdf } from '../stores/exportAnnotatedPdf.ts'
import { importAllCanvasFiles, importCanvasFileAndOpen } from '../stores/importCanvasFile.ts'
import { BoardPage } from './BoardPage.tsx'
import { menuIcon } from './platform/icons.ts'
import { Whiteboard } from './service.ts'
import { cacheItems } from './settings-items.ts'

const CacheSettings = lazy(async () => ({ default: (await import('./CacheSettings.tsx')).CacheSettings }))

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
    ribbon: 10,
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
  ctx.actions.register({
    id: 'whiteboard.export',
    title: () => t('menu.exportBoard'),
    icon: menuIcon('image-down'),
    group: 'edit',
    patterns: BOARD,
    // the picture is made of the board on screen
    run: ({ targets }) => {
      const open = ctx.whiteboard.open.find(targets[0]!)
      if (open) open.showExportMenu()
      else host.ui.notice(t('notice.exportBoardNotOpen'))
    },
  })
  ctx.actions.register({
    id: 'whiteboard.exportAnnotatedPdf',
    title: () => t('menu.exportAnnotatedPdf'),
    icon: menuIcon('file-output'),
    group: 'edit',
    patterns: [{ file: ['pdf'] }],
    run: ({ targets }) => exportAnnotatedPdf(host, ctx.whiteboard.annotations, targets[0]!),
  })
  ctx.actions.register({
    id: 'whiteboard.importCanvas',
    title: () => t('menu.importCanvas'),
    icon: 'board',
    group: 'edit',
    patterns: [{ file: ['canvas'] }],
    run: ({ targets }) => importCanvasFileAndOpen(host, targets[0]!),
  })
  ctx.actions.register({
    id: 'whiteboard.importAllCanvas',
    title: () => t('command.importAllCanvas'),
    icon: 'board',
    group: 'edit',
    run: () => importAllCanvasFiles(host),
  })
}
whiteboardView.inject = ['actions', 'addresses', 'i18n', 'views', 'whiteboard', 'workspace', 'vault', 'fs', 'remote']

/** The whiteboard's page of the settings. */
export function whiteboardSettings(ctx: Context) {
  ctx.settings.register({
    id: 'whiteboard',
    title: (t) => (t ?? ((key) => ctx.i18n.t(key)))('whiteboard.settings.title'),
    icon: 'board',
    component: CacheSettings,
    items: cacheItems,
    order: 60,
  })
}
whiteboardSettings.inject = ['i18n', 'notifications', 'remote', 'settings']

/** The whiteboard package's client side: the `ctx.whiteboard` service, the board page and its actions. */
export function whiteboardClient(ctx: Context) {
  ctx.inject(['i18n'], (inner) => void inner.i18n.define(whiteboardMessages))
  ctx.use(Whiteboard)
  ctx.use(whiteboardView)
  ctx.use(whiteboardSettings)
}
