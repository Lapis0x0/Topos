import type { Context } from '@topos/cordis'
import { toposAddress, useObservable, usePageHeader, type PageViewProps } from '@topos/core/client'
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { Chat } from '../components/chat-view/Chat.tsx'
import { ModalHost } from '../components/common/ModalHost.tsx'
import { AppProvider } from '../contexts/app-context.tsx'
import { LanguageProvider, type LanguageContextType } from '../contexts/language-context.tsx'
import { SettingsProvider } from '../contexts/settings-context.tsx'
import type { ChatSettings } from '../settings/settings.ts'
import { AGENT_CONFIG, readSettings, updateSettings } from './settings.ts'
import { Modals } from '../platform/modals.ts'
import { RemoteScope } from './remote-scope.ts'

export const CHAT_TYPE = 'chat'

export const chatAddress = (conversationId?: string) => toposAddress(CHAT_TYPE, conversationId ?? '')

/** The chat's words, as its components ask for them: by key, with what to say when there is none. */
function useWords(ctx: Context): LanguageContextType {
  const version = useObservable(ctx.i18n.version)
  return useMemo(
    () => ({
      language: ctx.i18n.locale.getSnapshot(),
      t: (key, fallback) => {
        const full = `agent.${key}`
        const text = ctx.i18n.t(full)
        return text === full ? (fallback ?? key) : text
      },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the version stands for the words
    [ctx, version],
  )
}

function useChatSettings(ctx: Context) {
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

/** `topos:chat/<conversation>`: a chat window. Without a conversation it starts a new one. */
export function ChatPage({ ctx, target, setAddress }: PageViewProps) {
  const pageHeader = usePageHeader()
  const { connection } = ctx.agent
  const [app] = useState(() => ctx.agent.createApp(new Modals()))
  const words = useWords(ctx)
  const settings = useChatSettings(ctx)
  const requested = (target.scheme === 'topos' && target.path) || undefined

  const [scope, setScope] = useState<RemoteScope | null>(null)
  useEffect(() => {
    connection.start()
    const next = new RemoteScope(connection)
    // eslint-disable-next-line react-hooks/set-state-in-effect -- made and thrown away with the effect, as a scope holds what it opened
    setScope(next)
    return () => next.dispose()
  }, [connection])

  const [configured, setConfigured] = useState(false)
  useEffect(() => {
    void ctx.config.ready(AGENT_CONFIG).then(() => setConfigured(true))
  }, [ctx])
  const conversations = useSyncExternalStore(connection.conversations.subscribe, connection.conversations.getSnapshot)
  const installed = useSyncExternalStore(connection.installed.subscribe, connection.installed.getSnapshot)
  const initial = requested === undefined ? undefined : conversations?.find(({ id }) => id === requested)
  // which CLI a new conversation starts with is known from the last one, else from what is installed
  const ready = configured && conversations !== null && (installed !== null || !!initial || !!settings.settings.chatOptions.lastAgent)

  const onConversationChange = useCallback((id: string | undefined) => setAddress(chatAddress(id)), [setAddress])

  return (
    <div className={pageHeader ? 'topos-agent-chat-view topos-agent-chat-view--with-header' : 'topos-agent-chat-view'}>
      {scope && ready && (
        <AppProvider value={app}>
          <LanguageProvider value={words}>
            <SettingsProvider value={settings}>
              <Chat
                connection={connection}
                scope={scope}
                initialConversation={initial}
                requestedConversationId={requested}
                pageHeader={pageHeader}
                onConversationChange={onConversationChange}
              />
              <ModalHost />
            </SettingsProvider>
          </LanguageProvider>
        </AppProvider>
      )}
    </div>
  )
}
