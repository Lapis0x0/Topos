import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import type { Context } from '@topos/cordis'
import { I18n, type I18nConfig } from './i18n.ts'
import { coreMessages } from './messages.ts'
import { Sidebar, ViewRegistry } from './registries.ts'
import { RemoteClient, type RemoteClientConfig } from './rpc-client.ts'
import { RemoteFileSystem, RemoteLinkResolver, RemoteVaultOps } from './remote-services.ts'
import { Commands } from './commands.ts'
import { Dialogs } from './dialogs.ts'
import { coreCommands } from './file-actions.ts'
import { Vault } from './vault.ts'
import { Workspace, type WorkspaceConfig } from './workspace.ts'
import { App } from './ui/App.tsx'
import { FileTree } from './ui/FileTree.tsx'
import { PlaceholderView } from './ui/PlaceholderView.tsx'

export * from '../shared/index.ts'
export * from './i18n.ts'
export * from './registries.ts'
export * from './rpc-client.ts'
export * from './remote-services.ts'
export * from './store.ts'
export * from './vault.ts'
export * from './workspace.ts'
export * from './commands.ts'
export * from './dialogs.ts'
export * from './file-actions.ts'
export { coreMessages } from './messages.ts'
export { CordisContext, useCtx, useObservable, useT } from './ui/hooks.ts'

/** Core's messages, the file tree panel and the fallback view for unknown files. */
export function coreContributions(ctx: Context) {
  ctx.i18n.define(coreMessages)
  ctx.sidebar.register({ id: 'files', title: () => ctx.i18n.t('core.files.title'), component: FileTree, order: 0 })
  ctx.views.register({ id: 'core.placeholder', extensions: '*', mode: 'page', component: PlaceholderView, priority: -1000 })
}
coreContributions.inject = ['i18n', 'sidebar', 'views', 'vault', 'workspace', 'dialogs', 'fs', 'vaultOps']

export interface ClientShellConfig {
  container: HTMLElement
}

/** Renders the application into `container` once every core service is ready; unmounts on dispose. */
export function clientShell(ctx: Context, config: ClientShellConfig) {
  ctx.effect(() => {
    const root = createRoot(config.container)
    root.render(createElement(App, { ctx }))
    // Command hotkeys work everywhere, so they are read before the focused element sees the key.
    const view = config.container.ownerDocument.defaultView ?? window
    const onKey = (event: KeyboardEvent) => {
      if (!ctx.dialogs.current.getSnapshot()) ctx.commands.handleKey(event)
    }
    view.addEventListener('keydown', onKey, true)
    return () => {
      view.removeEventListener('keydown', onKey, true)
      root.unmount()
    }
  }, 'client shell')
}
clientShell.inject = ['remote', 'i18n', 'sidebar', 'views', 'vault', 'workspace', 'commands', 'dialogs']

export interface CoreClientConfig {
  remote: RemoteClientConfig
  workspace: WorkspaceConfig
  i18n?: I18nConfig
}

/** Every core client service: RPC, file system, link resolution, vault listing, i18n, registries and the workspace. */
export function coreClient(ctx: Context, config: CoreClientConfig) {
  ctx.use(RemoteClient, config.remote)
  ctx.use(RemoteFileSystem)
  ctx.use(RemoteLinkResolver)
  ctx.use(RemoteVaultOps)
  ctx.use(Commands)
  ctx.use(Dialogs)
  ctx.use(Vault)
  ctx.use(I18n, config.i18n ?? {})
  ctx.use(ViewRegistry)
  ctx.use(Sidebar)
  ctx.use(Workspace, config.workspace)
  ctx.use(coreContributions)
  ctx.use(coreCommands)
}
