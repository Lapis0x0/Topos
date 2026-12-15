import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import type { Context } from '@topos/cordis'
import { I18n, type I18nConfig } from './i18n.ts'
import { coreMessages } from './messages.ts'
import { RemoteClient, type RemoteClientConfig } from './rpc-client.ts'
import { RemoteFileSystem, RemoteLinkResolver, RemoteVaultOps } from './remote-services.ts'
import { Actions } from './framework/actions.ts'
import { Dialogs } from './dialogs.ts'
import { coreActions } from './file-actions.ts'
import { Config, Settings } from './config.ts'
import { PluginManager, type OptionalPlugin } from './plugins.ts'
import { GeneralSettings, PluginSettings, SettingsView } from './ui/SettingsView.tsx'
import { detectLocale, type Locale } from './i18n.ts'
import { Vault } from './vault.ts'
import { Addresses, type AddressProvider, type Descriptor } from './framework/addresses.ts'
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
export * from './rpc-client.ts'
export * from './remote-services.ts'
export * from './store.ts'
export * from './vault.ts'
export * from './workspace.ts'
export * from './layout/tree.ts'
export { PageFooter, PageStatus, PageToolbar, type PageStatusProps } from './layout/PageShell.tsx'
export * from './hotkeys.ts'
export * from './framework/actions.ts'
export { ActionMenuHost, addressDragProps, DropLabel, HeaderActions, useAddressDrop, ADDRESSES_MIME } from './framework/ActionMenu.tsx'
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
export { formatSize, PlaceholderPage } from './framework/Placeholder.tsx'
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

/** A describer for addresses whose descriptor is fixed text, re-described when the language changes. */
function fixedDescriptor(ctx: Context, make: () => Descriptor): AddressProvider['describe'] {
  return (_, emit) => {
    emit(make())
    return ctx.i18n.version.subscribe(() => emit(make()))
  }
}

/**
 * Core's messages and its views: the file tree is the page view of folders,
 * search is `topos:search`, and the backlinks of a note are
 * `topos:backlinks?of=<note>`, following the current note without `of`.
 */
export function coreContributions(ctx: Context) {
  ctx.i18n.define(coreMessages)
  const t = (key: string) => ctx.i18n.t(key)
  ctx.addresses.register({
    id: 'core.search',
    scheme: { type: 'search' },
    describe: fixedDescriptor(ctx, () => ({ icon: 'search', title: t('core.search.title') })),
  })
  ctx.addresses.register({
    id: 'core.backlinks',
    scheme: { type: 'backlinks' },
    subject: true,
    describe: fixedDescriptor(ctx, () => ({ icon: 'link', title: t('core.backlinks.title') })),
  })
  ctx.views.register({
    id: 'core.files',
    title: () => t('core.files.title'),
    patterns: [{ folder: true }],
    scale: 'page',
    component: FileTree,
  })
  ctx.views.register({
    id: 'core.search',
    title: () => t('core.search.title'),
    patterns: [{ topos: 'search' }],
    scale: 'page',
    component: SearchPanel,
  })
  ctx.views.register({
    id: 'core.backlinks',
    title: () => t('core.backlinks.title'),
    patterns: [{ topos: 'backlinks' }],
    scale: 'page',
    component: BacklinksPanel,
  })
}
coreContributions.inject = ['i18n', 'addresses', 'views', 'actions', 'vault', 'workspace', 'dialogs', 'fs', 'vaultOps', 'remote']

/** The settings dialog, its core sections, and the interface language following the `general` configuration. */
export function coreSettings(ctx: Context) {
  ctx.settings.register({ id: 'general', title: () => ctx.i18n.t('core.settings.general'), component: GeneralSettings, order: -100 })
  ctx.settings.register({ id: 'plugins', title: () => ctx.i18n.t('core.settings.plugins'), component: PluginSettings, order: 100 })
  ctx.actions.register({
    id: 'app.settings',
    title: () => ctx.i18n.t('core.command.settings'),
    icon: 'settings',
    group: 'open',
    hotkey: 'Mod+,',
    run: () => ctx.dialogs.custom(ctx.i18n.t('core.settings.title'), () => createElement(SettingsView, { ctx })),
  })
  const applyLanguage = () => {
    const language = ctx.config.values('general').getSnapshot().language
    ctx.i18n.locale.set(language === 'en' || language === 'zh' ? (language as Locale) : detectLocale())
  }
  applyLanguage()
  ctx.effect(() => ctx.config.values('general').subscribe(applyLanguage), 'language follows the configuration')
  // The person's own hotkeys: `{ [actionId]: hotkey | null }` in the `hotkeys` configuration.
  const applyHotkeys = () => ctx.actions.overrides.set(ctx.config.values(HOTKEYS_CONFIG).getSnapshot() as Record<string, string | null>)
  applyHotkeys()
  ctx.effect(() => ctx.config.values(HOTKEYS_CONFIG).subscribe(applyHotkeys), 'hotkeys follow the configuration')
}
coreSettings.inject = ['settings', 'config', 'actions', 'dialogs', 'i18n', 'plugins']

/** The vault configuration namespace of rebound hotkeys. */
export const HOTKEYS_CONFIG = 'hotkeys'

export interface ClientShellConfig {
  container: HTMLElement
}

/** Renders the application into `container` once every core service is ready; unmounts on dispose. */
export function clientShell(ctx: Context, config: ClientShellConfig) {
  ctx.effect(() => {
    const root = createRoot(config.container)
    root.render(createElement(App, { ctx }))
    const detach = ctx.views.attachShell(ctx)
    // Action hotkeys work everywhere, so they are read before the focused element sees the key.
    const view = config.container.ownerDocument.defaultView ?? window
    const onKey = (event: KeyboardEvent) => {
      if (!ctx.dialogs.current.getSnapshot()) ctx.actions.handleKey(event, ctx.workspace.current()?.address)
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
  'views',
  'vault',
  'workspace',
  'actions',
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
  ctx.use(Actions)
  ctx.use(Dialogs)
  ctx.use(Vault)
  ctx.use(I18n, config.i18n ?? {})
  ctx.use(Addresses)
  ctx.use(Decorations)
  ctx.use(fileAddresses)
  ctx.use(Views)
  ctx.use(Workspace, config.workspace)
  ctx.use(Config)
  ctx.use(Settings)
  ctx.use(PluginManager, { catalog: config.plugins ?? [] })
  ctx.use(coreContributions)
  ctx.use(coreActions)
  ctx.use(coreSettings)
}
