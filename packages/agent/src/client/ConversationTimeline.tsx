import type { Context } from '@topos/cordis'
import { useObservable } from '@topos/core/client'
import { useMemo } from 'react'
import { CliChatSurface } from '../components/chat-view/CliChatSurface.tsx'
import { EmbeddedFrame, useOwnApp } from './EmbeddedFrame.tsx'
import type { EmbeddedChat, EmbeddedConversation } from './embedded.ts'

const nothing = () => {}

/**
 * What was said in an embedded conversation, with the tools at work and what
 * they ask of the person. It fills its container and scrolls by itself.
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
  const { scope, snapshot: following, rewrite } = conversation as EmbeddedChat
  const snapshot = useObservable(following)
  const app = useOwnApp(ctx)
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
  const offers = useMemo(() => ({ showInsertAction: onInsert !== undefined, showQuoteAction: false, showRetryAction: false }), [onInsert])
  return (
    <EmbeddedFrame ctx={ctx} app={ownApp} className="topos-agent-embedded-timeline">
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
            onRewriteUserMessage={rewrite}
            offers={offers}
          />
        )}
      </div>
    </EmbeddedFrame>
  )
}
