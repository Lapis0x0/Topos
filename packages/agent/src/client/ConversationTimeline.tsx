import type { Context } from '@topos/cordis'
import { useMemo, useState, useSyncExternalStore } from 'react'
import { CliChatSurface } from '../components/chat-view/CliChatSurface.tsx'
import { LayerRootContext } from '../components/common/popover/layer-root.ts'
import { ChatProviders } from './ChatProviders.tsx'
import { useKeepFocus } from './useKeepFocus.ts'
import type { EmbeddedChat, EmbeddedConversation } from './embedded.ts'

const nothing = () => {}

/**
 * What was said in an embedded conversation, with the tools at work and what
 * they ask of the person. It fills its container, scrolls by itself and keeps
 * all it opens inside its own element, so that the focus does not leave it.
 */
export function ConversationTimeline({
  ctx,
  conversation,
  onInsert,
}: {
  ctx: Context
  /** From `ctx.agent.embed()`. */
  conversation: EmbeddedConversation
  /** With it, answers offer to be put where the caret is. */
  onInsert?(markdown: string): void
}) {
  const { app, scope, snapshot: following } = conversation as EmbeddedChat
  const snapshot = useSyncExternalStore(following.subscribe, following.getSnapshot)
  const [element, setElement] = useState<HTMLElement | null>(null)
  useKeepFocus(element)
  const ownApp = useMemo(
    () => ({
      ...app,
      insertMarkdown: (markdown: string) => {
        onInsert?.(markdown)
        return true
      },
    }),
    [app, onInsert],
  )
  const offers = useMemo(() => ({ showInsertAction: onInsert !== undefined, showQuoteAction: false }), [onInsert])
  return (
    <div ref={setElement} tabIndex={-1} className="topos-agent-chat-view topos-agent-chat-view--embedded">
      <LayerRootContext value={element}>
        <ChatProviders ctx={ctx} app={ownApp}>
          <div className="topos-agent-chat-container topos-agent-chat-container--sidebar">
            {snapshot && (
              <CliChatSurface
                key={snapshot.surfaceId}
                snapshot={snapshot}
                cliRuntimeScope={scope}
                presentedDraft={null}
                showEmptyState={false}
                actions={scope.chatRuntimeActions}
                footerContent={null}
                bottomSpacerHeight={0}
                emptyStateTitle={null}
                onPresentedDraftHandled={nothing}
                offers={offers}
              />
            )}
          </div>
        </ChatProviders>
      </LayerRootContext>
    </div>
  )
}
