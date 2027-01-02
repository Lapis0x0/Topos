import { useEffect, useRef, useSyncExternalStore } from 'react'

import type { Followed } from '../../client/connection.ts'
import { fileAt } from '../../platform/app.ts'
import type { ComposeDraft } from '../../shared/compose.ts'
import type { ChatUserMessage } from '../../types/chat.ts'
import { addOrUpdateMentionable, createSelectionBlockMentionable } from '../../utils/chat/selection-mentionables.ts'
import { appendPlainText } from './chat-input/utils/plain-text-to-editor-state.ts'
import { newInputMessage } from './useChatInput.ts'

/** `message` with what `draft` says after it. */
export function withDraft(message: ChatUserMessage, { text, selection }: ComposeDraft): ChatUserMessage {
  const block =
    selection &&
    createSelectionBlockMentionable({
      file: fileAt(selection.path),
      content: selection.content,
      startLine: selection.startLine,
      endLine: selection.endLine,
      source: 'selection-pinned',
    })
  return {
    ...message,
    promptContent: null,
    content: text ? appendPlainText(message.content, text) : message.content,
    mentionables: block ? addOrUpdateMentionable(message.mentionables, block) : message.mentionables,
  }
}

/** Takes what `ctx.agent.compose` hands over, once the conversation it is for is there. */
export function useComposedDrafts({
  drafts,
  hasMessages,
  isRunning,
  isBusy,
  startNewChat,
  getLatestInputMessage,
  replaceInputMessage,
  focusMainInput,
  submit,
}: {
  drafts: Followed<readonly ComposeDraft[]>
  /** The conversation shown has begun. */
  hasMessages: boolean
  /** The agent is answering: what comes now waits in the input box. */
  isRunning: boolean
  /** On the way from one conversation to another, or sending. */
  isBusy: boolean
  startNewChat(): void
  getLatestInputMessage(): ChatUserMessage
  replaceInputMessage(message: ChatUserMessage): void
  focusMainInput(): void
  submit(message: ChatUserMessage): Promise<void>
}): void {
  const [draft] = useSyncExternalStore(drafts.subscribe, drafts.getSnapshot)
  const leaving = useRef<ComposeDraft | null>(null)
  useEffect(() => {
    if (!draft || isBusy) return
    if (draft.newConversation && hasMessages) {
      // asked once; the new conversation shows with a later render
      if (leaving.current !== draft) startNewChat()
      leaving.current = draft
      return
    }
    drafts.set(drafts.getSnapshot().filter((other) => other !== draft))
    if (draft.send && !isRunning) void submit(withDraft(newInputMessage(), draft))
    else {
      replaceInputMessage(withDraft(getLatestInputMessage(), draft))
      window.requestAnimationFrame(focusMainInput)
    }
  })
}
