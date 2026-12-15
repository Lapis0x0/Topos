import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import type { Context } from '@topos/cordis'
import { I18n, type I18nConfig } from './i18n.ts'
import { coreMessages } from './messages.ts'
import { Sidebar } from './registries.ts'
import { RemoteClient, type RemoteClientConfig } from './rpc-client.ts'
import { RemoteFileSystem, RemoteLinkResolver, RemoteVaultOps } from './remote-services.ts'
import { Commands } from './commands.ts'
import { Dialogs } from './dialogs.ts'
import { coreCommands } from './file-actions.ts'
import { Config, Settings } from './config.ts'
import { PluginManager, type OptionalPlugin } from './plugins.ts'
import { GeneralSettings, PluginSettings, SettingsView } from './ui/SettingsView.tsx'
import { detectLocale, type Locale } from './i18n.ts'
import { Vault } from './vault.ts'
import { Addresses } from './framework/addresses.ts'
import { Decorations } from './framework/decorations.ts'
import { fileAddresses } from './framework/files.ts'
import { Views } from './framework/views.ts'
import { Workspace, type WorkspaceConfig } from './workspace.ts'
import { App } from './ui/App.tsx'
import { FileTree } from './ui/FileTree.tsx'
import { SearchPanel } from './ui/SearchPanel.tsx'
import { BacklinksPanel } from './ui/BacklinksPanel.tsx'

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
export * from './config.ts'
export * from './plugins.ts'
export * from './framework/live.ts'
export * from './framework/addresses.ts'
export * from './framework/decorations.ts'
export { fileAddresses } from './framework/files.ts'
export * from './framework/views.ts'
export { Embed, EmbedChain, useEmbedChain, MAX_EMBED_DEPTH, type EmbedProps } from './framework/Embed.tsx'
export { openAddress } from './framework/open.ts'
export { formatSize, PlaceholderPage } from './framework/PageHost.tsx'
export {
  AddressRef,
  AddressRow,
  titleOf,
  useDescriptor,
  useMarks,
  type AddressRefProps,
  type AddressRowProps,
} from './framework/AddressViews.tsx'
export { SettingRow } from './ui/SettingsView.tsx'
export { openSearch } from './ui/SearchPanel.tsx'
export { MatchLine } from './ui/MatchLine.tsx'
export { coreMessages } from './messages.ts'
export { CordisContext, useCtx, useObservable, useT } from './ui/hooks.ts'

/** Core's messages, the file tree panel and the fallback view for unknown files. */
export function coreContributions(ctx: Context) {
  ctx.i18n.define(coreMessages)
  ctx.sidebar.register({ id: 'files', title: () => ctx.i18n.t('core.files.title'), component: FileTree, order: 0 })
  ctx.sidebar.register({ id: 'search', title: () => ctx.i18n.t('core.search.title'), component: SearchPanel, order: 10 })
  ctx.sidebar.register({ id: 'backlinks', title: () => ctx.i18n.t('core.backlinks.title'), component: BacklinksPanel, order: 20 })
}
coreContributions.inject = ['i18n', 'sidebar', 'views', 'vault', 'workspace', 'dialogs', 'fs', 'vaultOps', 'remote']

/** The settings dialog, its core sections, and the interface language following the `general` configuration. */
export function coreSettings(ctx: Context) {
  ctx.settings.register({ id: 'general', title: () => ctx.i18n.t('core.settings.general'), component: GeneralSettings, order: -100 })
  ctx.settings.register({ id: 'plugins', title: () => ctx.i18n.t('core.settings.plugins'), component: PluginSettings, order: 100 })
  ctx.commands.register({
    id: 'app.settings',
    title: () => ctx.i18n.t('core.command.settings'),
    hotkey: 'Mod+,',
    run: () => ctx.dialogs.custom(ctx.i18n.t('core.settings.title'), () => createElement(SettingsView, { ctx })),
  })
  const applyLanguage = () => {
    const language = ctx.config.values('general').getSnapshot().language
    ctx.i18n.locale.set(language === 'en' || language === 'zh' ? (language as Locale) : detectLocale())
  }
  applyLanguage()
  ctx.effect(() => ctx.config.values('general').subscribe(applyLanguage), 'language follows the configuration')
}
coreSettings.inject = ['settings', 'config', 'commands', 'dialogs', 'i18n', 'plugins']

export interface ClientShellConfig {
  container: HTMLElement
}

/** Renders the application into `container` once every core service is ready; unmounts on dispose. */
export function clientShell(ctx: Context, config: ClientShellConfig) {
  ctx.effect(() => {
    const root = createRoot(config.container)
    root.render(createElement(App, { ctx }))
    const detach = ctx.views.attachShell(ctx)
    // Command hotkeys work everywhere, so they are read before the focused element sees the key.
    const view = config.container.ownerDocument.defaultView ?? window
    const onKey = (event: KeyboardEvent) => {
      if (!ctx.dialogs.current.getSnapshot()) ctx.commands.handleKey(event)
    }
    view.addEventListener('keydown', onKey, true)
    return () => {
      view.removeEventListener('keydown', onKey, true)
      detach()
      root.unmount()
    }
  }, 'client shell')
}
clientShell.inject = [
  'remote',
  'i18n',
  'addresses',
  'decorations',
  'sidebar',
  'views',
  'vault',
  'workspace',
  'commands',
  'dialogs',
  'settings',
  'config',
  'plugins',
]

export interface CoreClientConfig {
  remote: RemoteClientConfig
  workspace: WorkspaceConfig
  i18n?: I18nConfig
  /** The optional plugins of this build, switched on and off in the settings. */
  plugins?: readonly OptionalPlugin[]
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
  ctx.use(Addresses)
  ctx.use(Decorations)
  ctx.use(fileAddresses)
  ctx.use(Views)
  ctx.use(Sidebar)
  ctx.use(Workspace, config.workspace)
  ctx.use(Config)
  ctx.use(Settings)
  ctx.use(PluginManager, { catalog: config.plugins ?? [] })
  ctx.use(coreContributions)
  ctx.use(coreCommands)
  ctx.use(coreSettings)
}
