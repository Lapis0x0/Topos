import type { Context } from '@topos/cordis'
import { ADDRESSES_MIME, parseAddress } from '@topos/core/client'
import type { MenuEntry } from '@topos/ui'
import type { BoardHost, VaultEntry } from '../../platform/types.ts'
import type { WhiteboardRemoteApi } from '../../shared/remote.ts'
import { menuIcon } from './icons.ts'
import { createCardEditor, createContentView, createRenderer } from './markdown.ts'
import { createPrivateScope } from './storage.ts'
import { createVaultHost } from './vault.ts'
import { createMathEngine, createTypesetWorker, typesetVersion } from './worker.ts'

declare module '@topos/core/client' {
  interface RemoteServices {
    whiteboard: WhiteboardRemoteApi
  }
}

/** Run operations of one namespace one after another. */
function exclusive() {
  const tails = new Map<string, Promise<unknown>>()
  return <T>(namespace: string, operation: () => T | PromiseLike<T>): Promise<T> => {
    const run = (tails.get(namespace) ?? Promise.resolve()).then(operation, operation)
    tails.set(
      namespace,
      run.then(
        () => {},
        () => {},
      ),
    )
    return run
  }
}

/** `BoardHost` on the services of `ctx`. One for the plugin; what belongs to one view is in its `BoardViewContext`. */
export function createBoardHost(ctx: Context): BoardHost {
  const math = createMathEngine()
  ctx.effect(() => () => math.dispose(), 'whiteboard.math')
  const vault = createVaultHost(ctx)
  // a board embeds nothing of itself by way of its cards' text: cards say which board they are on by their source path
  const board = () => undefined
  const unavailable = (what: string) => Promise.reject(new Error(`${what} is not available`))
  return {
    vault,
    t: (key, fallback) => {
      const full = `whiteboard.${key}`
      const text = ctx.i18n.t(full)
      return text === full ? (fallback ?? key) : text
    },
    ui: {
      notice: (message) => void ctx.notifications.show({ message }),
      confirm: ({ title, message, ctaText }) => ctx.dialogs.confirm({ title, message, confirmLabel: ctaText }),
      createMarkdownRenderer: () => createRenderer(ctx, board),
      createMarkdownContentView: (options) => createContentView(ctx, options, board),
      createMarkdownEditor: (options) => createCardEditor(ctx, options),
      showMenu: (event, items) => {
        const entries = items.map((item, i): MenuEntry =>
          item.kind === 'separator'
            ? { kind: 'separator' }
            : {
                id: String(i),
                label: item.title,
                icon: item.icon === undefined ? undefined : menuIcon(item.icon),
                disabled: item.disabled,
                run: () => void item.onSelect(),
              },
        )
        ctx.actions.showEntries(ctx.i18n.t('whiteboard.menu.label'), entries, { x: event.clientX, y: event.clientY })
      },
      resolveDropEntries: (event) => {
        const data = event.dataTransfer?.getData(ADDRESSES_MIME)
        if (!data) return []
        return (JSON.parse(data) as string[]).flatMap((address): VaultEntry[] => {
          const target = parseAddress(address)
          const entry = target.scheme === 'path' ? vault.getEntry(target.path) : null
          return entry ? [entry] : []
        })
      },
      openFileAt: async ({ path, newLeaf }) => {
        ctx.workspace.open(path, { newTab: newLeaf, reveal: { focus: true } })
        return true
      },
      canSaveFile: () => false,
      saveFile: () => unavailable('saving outside the vault'),
    },
    pdf: { open: () => unavailable('PDF'), addAnnotations: () => unavailable('PDF') },
    math: { layout: math.layout },
    network: {
      requestBinary: async (url) => {
        const { contentType, body } = await ctx.remote.service('whiteboard').webImage(url)
        return { contentType, body: body.slice().buffer }
      },
    },
    background: { upsert: () => {}, remove: () => {} },
    paths: { runExclusive: exclusive() },
    privateStorage: {
      synchronized: createPrivateScope(ctx, '.topos/config/whiteboard'),
      deviceLocal: createPrivateScope(ctx, '.topos/cache/whiteboard'),
    },
    workers: { create: createTypesetWorker, version: typesetVersion },
  }
}
