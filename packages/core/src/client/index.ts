import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import type { Context } from '@topos/cordis'
import { parseAddress } from '../shared/index.ts'
import { I18n, type I18nConfig } from './i18n.ts'
import { coreMessages } from './messages.ts'
import { RemoteClient, type RemoteClientConfig } from './rpc-client.ts'
import { PendingEditsClient } from './pending-edits.ts'
import { RemoteFileSystem, RemoteLinkResolver, RemoteVaultOps } from './remote-services.ts'
import { Actions } from './framework/actions.ts'
import { Dialogs } from './dialogs.ts'
import { Notifications } from './notifications.ts'
import { Previews } from './framework/previews.ts'
import { coreActions } from './file-actions.ts'
import { FileUndo } from './file-undo.ts'
import { desktopUpdates } from './desktop-updates.ts'
import { APPEARANCE_CONFIG, applyAppearance, readAppearance } from './appearance.ts'
import { Config } from './config.ts'
import { Settings, settingsAt, showSettings, type SettingsConfig } from './settings.ts'
import { readRibbon, RIBBON_CONFIG } from './ribbon.ts'
import { PluginManager, type OptionalPlugin } from './plugins.ts'
import { SettingsView } from './views/SettingsView.tsx'
import { AppearanceSettings, GeneralSettings, HotkeySettings, PluginSettings } from './views/SettingsPages.tsx'
import { appearanceItems, generalItems, hotkeyItems, pluginItems } from './views/settings-items.ts'
import { detectLocale, type Locale, type Translate } from './i18n.ts'
import { Vault } from './vault.ts'
import { Addresses, type AddressProvider, type Descriptor } from './framework/addresses.ts'
import { Decorations } from './framework/decorations.ts'
import { fileAddresses } from './framework/files.ts'
import { Views } from './framework/views.ts'
import { Workspace, type WorkspaceConfig } from './workspace.ts'
import { App } from './ui/App.tsx'
import { SettingsWindow } from './ui/SettingsWindow.tsx'
import { settingsWindow } from './settings-window.ts'
import { ImageCard, IMAGE_EXTENSIONS } from './views/ImageCard.tsx'
import { FilesView } from './views/FilesView.tsx'
import { SearchView } from './views/SearchView.tsx'
import { BacklinksView } from './views/BacklinksView.tsx'
import { NoteView } from './views/NoteView.tsx'
import { Welcome } from './views/Welcome.tsx'
import { OutlineView } from './views/OutlineView.tsx'

export * from '../shared/index.ts'
export * from './i18n.ts'
export * from './rpc-client.ts'
export * from './remote-services.ts'
export { PendingEditsClient } from './pending-edits.ts'
export * from './store.ts'
export * from './vault.ts'
export * from './workspace.ts'
export * from './layout/tree.ts'
export {
  PageFooter,
  PageStatus,
  PageToolbar,
  usePageHeader,
  usePageTitleShown,
  usePageMode,
  useReportReading,
  type PageStatusProps,
} from './layout/PageShell.tsx'
export * from './hotkeys.ts'
export * from './framework/actions.ts'
export {
  ActionMenuHost,
  addressDragProps,
  DropLabel,
  HeaderActions,
  useAddressDrop,
  usePublishedTargets,
  ADDRESSES_MIME,
} from './framework/ActionMenu.tsx'
export * from './dialogs.ts'
export * from './notifications.ts'
export { FileUndo } from './file-undo.ts'
export { SETTINGS_QUERY } from './settings-window.ts'
export { desktopUpdates } from './desktop-updates.ts'
export { pageScheme } from './appearance.ts'
export * from './file-actions.ts'
export * from './config.ts'
export * from './plugins.ts'
export * from './framework/live.ts'
export * from './framework/addresses.ts'
export * from './framework/decorations.ts'
export * from './framework/previews.ts'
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
export {
  Settings,
  showSettings,
  type SettingItem,
  type SettingsConfig,
  type SettingsSection,
  type SettingsSectionProps,
} from './settings.ts'
export { openSearch } from './views/SearchView.tsx'
export { Snippet } from './views/Snippet.tsx'
export { coreMessages } from './messages.ts'
export { CordisContext, FrameworkContext, useCtx, useFramework, useObservable, useT } from './ui/hooks.ts'

/** A describer for addresses whose descriptor is fixed text, re-described when the language changes. */
function fixedDescriptor(ctx: Context, make: () => Descriptor): AddressProvider['describe'] {
  return (_, emit) => {
    emit(make())
    return ctx.i18n.version.subscribe(() => emit(make()))
  }
}

/**
 * Core's messages and its views: the file tree is the page view of folders,
 * search is `topos:search`, a new tab is `topos:new`, and what is known about
 * a note is `topos:note?of=<note>`, with its two parts also on their own as
 * `topos:outline` and `topos:backlinks`; without `of` they follow the current note.
 */
export function coreContributions(ctx: Context) {
  ctx.i18n.define(coreMessages)
  const t = (key: string) => ctx.i18n.t(key)
  const kinds = [
    { type: 'search', icon: 'search', title: 'core.search.title', component: SearchView },
    { type: 'new', icon: 'tab', title: 'core.tabs.new', component: Welcome },
    { type: 'note', icon: 'note', title: 'core.pane.currentNote', component: NoteView, subject: [{ file: '*' }] },
    { type: 'backlinks', icon: 'link', title: 'core.backlinks.title', component: BacklinksView, subject: [{ file: '*' }] },
    { type: 'outline', icon: 'outline', title: 'core.outline.title', component: OutlineView, subject: [{ file: ['md'] }] },
  ] as const
  for (const kind of kinds) {
    ctx.addresses.register({
      id: `core.${kind.type}`,
      scheme: { type: kind.type },
      subject: 'subject' in kind ? kind.subject : undefined,
      describe: fixedDescriptor(ctx, () => ({ icon: kind.icon, title: t(kind.title) })),
    })
    ctx.views.register({
      id: `core.${kind.type}`,
      title: () => t(kind.title),
      patterns: [{ topos: kind.type }],
      scale: 'page',
      component: kind.component,
    })
  }
  ctx.views.register({
    id: 'core.files',
    title: () => t('core.files.title'),
    patterns: [{ folder: true }],
    scale: 'page',
    component: FilesView,
  })
  ctx.views.register({
    id: 'core.image',
    title: () => t('core.image.title'),
    patterns: [{ file: IMAGE_EXTENSIONS }],
    scale: 'card',
    component: ImageCard,
  })
}
coreContributions.inject = ['i18n', 'addresses', 'views', 'actions', 'vault', 'workspace', 'dialogs', 'fs', 'vaultOps', 'remote']

/** The settings, their core sections, and the interface language following the `general` configuration. */
export function coreSettings(ctx: Context) {
  const title = (key: string) => (t?: Translate) => (t ?? ctx.i18n.t.bind(ctx.i18n))(`core.settings.${key}`)
  ctx.settings.register({
    id: 'general',
    title: title('general'),
    icon: 'sliders',
    group: 'options',
    component: GeneralSettings,
    items: generalItems,
    order: -100,
  })
  ctx.settings.register({
    id: 'appearance',
    title: title('appearance'),
    icon: 'palette',
    group: 'options',
    component: AppearanceSettings,
    items: appearanceItems,
    order: -90,
  })
  ctx.settings.register({
    id: 'hotkeys',
    title: title('hotkeys'),
    icon: 'keyboard',
    group: 'options',
    component: HotkeySettings,
    items: () => hotkeyItems(ctx),
    order: -80,
  })
  ctx.settings.register({
    id: 'plugins',
    title: title('plugins'),
    icon: 'plugin',
    group: 'options',
    component: PluginSettings,
    items: () => pluginItems(ctx),
    order: -70,
  })
  ctx.addresses.register({
    id: 'core.settings',
    scheme: { type: 'settings' },
    open: (address) => showSettings(ctx, address.scheme === 'topos' ? address.path : ''),
    describe: (address, emit) => {
      const update = () => {
        const path = address.scheme === 'topos' ? address.path : ''
        const page = path ? settingsAt(ctx.settings.sections.getSnapshot(), path).page : undefined
        emit({ icon: 'settings', title: page ? page.title() : ctx.i18n.t('core.settings.title') })
      }
      update()
      const offSections = ctx.settings.sections.subscribe(update)
      const offLocale = ctx.i18n.version.subscribe(update)
      return () => {
        offSections()
        offLocale()
      }
    },
  })
  ctx.views.register({
    id: 'core.settings',
    title: () => ctx.i18n.t('core.settings.title'),
    patterns: [{ topos: 'settings' }],
    scale: 'page',
    header: false,
    component: SettingsView,
  })
  ctx.effect(
    () =>
      ctx.workspace.modal.subscribe(() => {
        const address = ctx.workspace.modal.getSnapshot()?.address
        const target = address === undefined ? undefined : parseAddress(address)
        if (target?.scheme === 'topos' && target.type === 'settings') ctx.settings.last = target.path
      }),
    'the settings open where they were',
  )
  ctx.actions.register({
    id: 'app.settings',
    title: () => ctx.i18n.t('core.command.settings'),
    icon: 'settings',
    group: 'open',
    hotkey: 'Mod+,',
    run: () => showSettings(ctx),
  })
  ctx.actions.register({
    id: 'layout.toggle.ribbon',
    title: () => ctx.i18n.t('core.layout.toggle.ribbon'),
    group: 'open',
    run: () => ctx.config.update(RIBBON_CONFIG, { shown: !readRibbon(ctx.config.values(RIBBON_CONFIG).getSnapshot()).shown }),
  })
  const applyLanguage = () => {
    const language = ctx.config.values('general').getSnapshot().language
    ctx.i18n.locale.set(language === 'en' || language === 'zh' ? (language as Locale) : detectLocale())
  }
  applyLanguage()
  ctx.effect(() => ctx.config.values('general').subscribe(applyLanguage), 'language follows the configuration')
  const appearance = ctx.config.values(APPEARANCE_CONFIG)
  // not before it is read: until then the page looks as it did last time
  let read = false
  const applyLook = () => {
    if (read && typeof document !== 'undefined') applyAppearance(readAppearance(appearance.getSnapshot()))
  }
  ctx.effect(() => appearance.subscribe(applyLook), 'the look follows the configuration')
  void ctx.config.ready(APPEARANCE_CONFIG).then(() => {
    read = true
    applyLook()
  })
  // The person's own hotkeys: `{ [actionId]: hotkey | null }` in the `hotkeys` configuration.
  const applyHotkeys = () => ctx.actions.overrides.set(ctx.config.values(HOTKEYS_CONFIG).getSnapshot() as Record<string, string | null>)
  applyHotkeys()
  ctx.effect(() => ctx.config.values(HOTKEYS_CONFIG).subscribe(applyHotkeys), 'hotkeys follow the configuration')
}
coreSettings.inject = ['remote', 'settings', 'config', 'actions', 'dialogs', 'i18n', 'plugins', 'addresses', 'views', 'workspace']

/** The vault configuration namespace of rebound hotkeys. */
export const HOTKEYS_CONFIG = 'hotkeys'

export interface ClientShellConfig {
  container: HTMLElement
}

/** Renders the application into `container` once every core service is ready; unmounts on dispose. */
export function clientShell(ctx: Context, config: ClientShellConfig) {
  ctx.effect(() => {
    const root = createRoot(config.container)
    const { tabless } = ctx.workspace
    root.render(createElement(tabless ? SettingsWindow : App, { ctx }))
    const detach = ctx.views.attachShell(config.container, ctx)
    const stopPreviews = ctx.previews.attach(config.container.ownerDocument)
    const view = config.container.ownerDocument.defaultView ?? window
    const unmount = () => {
      stopPreviews()
      detach()
      root.unmount()
    }
    // the actions are the vault's window's; this one has a few keys of its own
    if (tabless) return unmount
    // Two passes: a few application keys before the focused view sees them, the rest after, if the view left them alone.
    const pass = (which: 'preempt' | 'after') => (event: KeyboardEvent) => {
      if (!ctx.dialogs.current.getSnapshot()) ctx.actions.handleKey(event, ctx.workspace.current()?.address, which)
    }
    const preempt = pass('preempt')
    const after = pass('after')
    view.addEventListener('keydown', preempt, true)
    view.addEventListener('keydown', after)
    return () => {
      view.removeEventListener('keydown', preempt, true)
      view.removeEventListener('keydown', after)
      unmount()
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
  'notifications',
  'previews',
  'settings',
  'config',
  'plugins',
]

export interface CoreClientConfig {
  remote: RemoteClientConfig
  workspace: WorkspaceConfig
  i18n?: I18nConfig
  settings?: SettingsConfig
  /** The optional plugins of this build, switched on and off in the settings. */
  plugins?: readonly OptionalPlugin[]
}

/** Every core client service: RPC, file system, link resolution, vault listing, i18n, registries and the workspace. */
export function coreClient(ctx: Context, config: CoreClientConfig) {
  ctx.use(RemoteClient, config.remote)
  ctx.use(RemoteFileSystem)
  ctx.use(RemoteLinkResolver)
  ctx.use(PendingEditsClient)
  ctx.use(RemoteVaultOps)
  ctx.use(Actions)
  ctx.use(Dialogs)
  ctx.use(Notifications)
  ctx.use(FileUndo)
  ctx.use(Previews)
  ctx.use(Vault)
  ctx.use(I18n, config.i18n ?? {})
  ctx.use(Addresses)
  ctx.use(Decorations)
  ctx.use(fileAddresses)
  ctx.use(Views)
  ctx.use(Workspace, config.workspace)
  ctx.use(Config)
  ctx.use(Settings, config.settings ?? {})
  ctx.use(PluginManager, { catalog: config.plugins ?? [] })
  ctx.use(coreContributions)
  ctx.use(coreActions)
  ctx.use(coreSettings)
  const desktop = typeof window === 'undefined' ? undefined : window.toposDesktop
  if (!desktop) return
  if (config.workspace.openIn) ctx.use(settingsWindow, { bridge: desktop })
  else ctx.use(desktopUpdates, { bridge: desktop })
}
