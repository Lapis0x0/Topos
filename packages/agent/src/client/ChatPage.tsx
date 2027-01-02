import { usePageHeader, type PageViewProps } from '@topos/core/client'
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { Chat } from '../components/chat-view/Chat.tsx'
import type { SavedDraft } from '../components/chat-view/useChatInput.ts'
import { ChatProviders, useChatSettings } from './ChatProviders.tsx'
import { AGENT_CONFIG } from './settings.ts'
import { Modals } from '../platform/modals.ts'
import { chatAddress } from './open-chat.ts'
import { RemoteScope } from './remote-scope.ts'

/** `topos:chat/<conversation>`: a chat window. Without a conversation it starts a new one. */
export function ChatPage({ ctx, target, setAddress, state, onStateChange }: PageViewProps<{ draft?: SavedDraft }>) {
  const [savedDraft] = useState(state?.draft)
  const onDraftChange = useCallback((draft: SavedDraft | undefined) => onStateChange({ draft }), [onStateChange])
  const pageHeader = usePageHeader()
  const { connection } = ctx.agent
  const [app] = useState(() => ctx.agent.createApp(new Modals()))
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
        <ChatProviders ctx={ctx} app={app}>
          <Chat
            connection={connection}
            drafts={ctx.agent.drafts}
            scope={scope}
            initialConversation={initial}
            requestedConversationId={requested}
            pageHeader={pageHeader}
            savedDraft={savedDraft}
            onDraftChange={onDraftChange}
            onConversationChange={onConversationChange}
          />
        </ChatProviders>
      )}
    </div>
  )
}
