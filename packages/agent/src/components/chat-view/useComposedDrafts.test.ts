// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it, vi } from 'vitest'
import { Followed } from '../../client/connection.ts'
import type { ComposeDraft } from '../../shared/compose.ts'
import type { ChatUserMessage } from '../../types/chat.ts'
import { useComposedDrafts, withDraft } from './useComposedDrafts.ts'
import { newInputMessage } from './useChatInput.ts'
import { editorStateToPlainText } from './chat-input/utils/editor-state-to-plain-text.ts'

const textOf = (message: ReturnType<typeof newInputMessage>) => editorStateToPlainText(message.content)

describe('a draft another plugin hands over', () => {
  it('goes after what the person was writing', () => {
    const first = withDraft(newInputMessage(), { text: 'one\ntwo' })
    expect(textOf(first)).toBe('one\ntwo')
    const second = withDraft(first, { text: 'three' })
    expect(textOf(second)).toBe('one\ntwo\nthree')
    expect(second.id).toBe(first.id)
  })

  it('quotes the passage, once', () => {
    const selection = { path: 'Folder/Note.md', content: 'a passage', startLine: 3, endLine: 4 }
    const quoted = withDraft(withDraft(newInputMessage(), { selection }), { selection, text: 'Why?' })
    expect(quoted.mentionables).toMatchObject([
      { type: 'block', file: { path: 'Folder/Note.md' }, content: 'a passage', startLine: 3, endLine: 4, source: 'selection-pinned' },
    ])
    expect(textOf(quoted)).toBe('Why?')
  })
})

describe('a chat window that is handed a draft', () => {
  const window = async (state = { hasMessages: false, isRunning: false, isBusy: false }) => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    const drafts = new Followed<readonly ComposeDraft[]>([])
    let box = withDraft(newInputMessage(), { text: 'half a thought' })
    const sent: string[] = []
    const startNewChat = vi.fn()
    function Window(props: typeof state) {
      useComposedDrafts({
        ...props,
        drafts,
        startNewChat,
        getLatestInputMessage: () => box,
        replaceInputMessage: (message: ChatUserMessage) => void (box = message),
        focusMainInput: () => {},
        submit: async (message) => void sent.push(textOf(message)),
      })
      return null
    }
    const root = createRoot(document.createElement('div'))
    const show = (next: Partial<typeof state> = {}) => act(async () => root.render(createElement(Window, { ...state, ...next })))
    await show()
    return { show, sent, startNewChat, box: () => textOf(box), give: (draft: ComposeDraft) => act(async () => drafts.set([draft])) }
  }

  it('sends it, and leaves what the person was writing', async () => {
    const { give, sent, box } = await window()
    await give({ text: 'Why?', send: true })
    expect(sent).toEqual(['Why?'])
    expect(box()).toBe('half a thought')
  })

  it('keeps it in the input box while an answer is under way', async () => {
    const { give, sent, box } = await window({ hasMessages: true, isRunning: true, isBusy: false })
    await give({ text: 'Why?', send: true })
    expect(sent).toEqual([])
    expect(box()).toBe('half a thought\nWhy?')
  })

  it('waits for the new conversation it asks for', async () => {
    const { give, show, sent, startNewChat } = await window({ hasMessages: true, isRunning: true, isBusy: false })
    await give({ text: 'Why?', send: true, newConversation: true })
    await show({ isBusy: true })
    await show({ isBusy: false })
    expect(startNewChat).toHaveBeenCalledTimes(1)
    expect(sent).toEqual([])
    await show({ hasMessages: false, isRunning: false })
    expect(sent).toEqual(['Why?'])
  })
})
