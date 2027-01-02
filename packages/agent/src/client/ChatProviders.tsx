import type { Context } from '@topos/cordis'
import { useObservable } from '@topos/core/client'
import { type ReactNode, useMemo } from 'react'
import { ModalHost } from '../components/common/ModalHost.tsx'
import { AppProvider } from '../contexts/app-context.tsx'
import { LanguageProvider, type LanguageContextType } from '../contexts/language-context.tsx'
import { SettingsProvider } from '../contexts/settings-context.tsx'
import type { App } from '../platform/app.ts'
import type { ChatSettings } from '../settings/settings.ts'
import { AGENT_CONFIG, readSettings, updateSettings } from './settings.ts'
import { translate } from './words.ts'

function useWords(ctx: Context): LanguageContextType {
  const version = useObservable(ctx.i18n.version)
  return useMemo(
    () => ({
      language: ctx.i18n.locale.getSnapshot(),
      t: translate(ctx),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the version stands for the words
    [ctx, version],
  )
}

export function useChatSettings(ctx: Context) {
  const values = useObservable(ctx.config.values(AGENT_CONFIG))
  return useMemo(
    () => ({
      settings: readSettings(ctx),
      updateSettings: (updater: (current: ChatSettings) => ChatSettings) => updateSettings(ctx, updater),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the values are what `readSettings` reads
    [ctx, values],
  )
}

/** What the chat's components take from around them, and the dialogs they open. `app` is the one of this view. */
export function ChatProviders({ ctx, app, children }: { ctx: Context; app: App; children: ReactNode }) {
  return (
    <AppProvider value={app}>
      <LanguageProvider value={useWords(ctx)}>
        <SettingsProvider value={useChatSettings(ctx)}>
          {children}
          <ModalHost />
        </SettingsProvider>
      </LanguageProvider>
    </AppProvider>
  )
}
