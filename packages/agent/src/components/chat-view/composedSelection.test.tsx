// @vitest-environment happy-dom
import { act, useCallback } from 'react'
import { createRoot } from 'react-dom/client'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Followed } from '../../client/connection.ts'
import type { App } from '../../platform/app.ts'
import type { ComposeDraft } from '../../shared/compose.ts'
import type { ChatUserMessage } from '../../types/chat.ts'
import MessageInputCore from './chat-input/MessageInputCore.tsx'
import { useMentionableName } from './chat-input/useMentionableName.ts'
import { useChatInput } from './useChatInput.ts'
import { useComposedDrafts } from './useComposedDrafts.ts'
import UserMessageCard from './UserMessageCard.tsx'

const shown = vi.hoisted(() => ({ mode: 'inline' as 'inline' | 'badge' }))
vi.mock('../../contexts/app-context.tsx', () => ({ useApp: () => APP }))
vi.mock('../../contexts/language-context.tsx', () => {
  const t = (key: string, fallback?: string) => fallback ?? key
  return { useLanguage: () => ({ language: 'en', t }) }
})
vi.mock('../../contexts/settings-context.tsx', () => ({
  useSettings: () => ({ settings: { chatOptions: { mentionDisplayMode: shown.mode } }, updateSettings: vi.fn() }),
}))

let select: Parameters<App['workspace']['onNoteSelection']>[0]
const APP = {
  workspace: {
    onNoteSelection: (listener: typeof select) => {
      select = listener
      return () => {}
    },
    openableExtensions: () => [],
    getActiveFile: () => null,
    onActiveFileChange: () => () => {},
  },
  vault: {
    getFiles: () => [],
    getFolders: () => [],
    getFileByPath: (path: string) => ({ path, name: path, basename: path, extension: 'md' }),
  },
} as unknown as App

const passage = { path: 'Note.md', content: 'a passage', startLine: 3, endLine: 3 }

/** The input box of the chat with its real editor, and what it holds and sends. */
async function chatWindow() {
  const drafts = new Followed<readonly ComposeDraft[]>([])
  const sent: ChatUserMessage[] = []
  let latest!: () => ChatUserMessage
  function Window() {
    const input = useChatInput(APP, 'codex')
    latest = input.getLatestInputMessage
    const { nameOf } = useMentionableName()
    useComposedDrafts({
      drafts,
      nameOf: shown.mode === 'inline' ? nameOf : null,
      hasMessages: false,
      isRunning: false,
      isBusy: false,
      startNewChat: () => {},
      getLatestInputMessage: input.getLatestInputMessage,
      replaceInputMessage: input.replaceInputMessage,
      focusMainInput: useCallback(() => {}, []),
      submit: async (message) => void sent.push(message),
    })
    return (
      <MessageInputCore
        initialSerializedEditorState={input.getLatestInputContent()}
        replacementVersion={input.inputReplacementVersion}
        onChange={input.handleMainInputChange}
        onEnter={() => {}}
        mentionables={input.inputMessage.mentionables}
        setMentionables={input.handleMainInputMentionablesChange}
        mentionDisplayMode={shown.mode}
      />
    )
  }
  const element = document.body.appendChild(document.createElement('div'))
  const settle = (work: () => void) =>
    act(async () => {
      work()
      await new Promise((done) => setTimeout(done, 20))
    })
  await settle(() => createRoot(element).render(<Window />))
  return {
    element,
    sent,
    held: () => latest().mentionables,
    compose: (draft: ComposeDraft) => settle(() => drafts.set([draft])),
    select: (selection: Parameters<typeof select>[0]) => settle(() => select(selection)),
  }
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  document.body.replaceChildren()
})

describe.each(['inline', 'badge'] as const)('a passage handed to the input box, shown %s', (mode) => {
  beforeEach(() => void (shown.mode = mode))

  it.each([{}, { text: 'Why?' }])('stays in it, with $text', async (draft) => {
    const { element, held, compose } = await chatWindow()
    await compose({ selection: passage, ...draft })
    expect(held()).toMatchObject([{ type: 'block', content: 'a passage', source: 'selection-pinned' }])
    expect(element.querySelectorAll('.topos-agent-mention')).toHaveLength(mode === 'inline' ? 1 : 0)
    if (draft.text) expect(element.textContent).toContain(draft.text)
  })

  it('stays when it was selected in the note, and the selection goes', async () => {
    const { held, compose, select } = await chatWindow()
    await select({ ...passage, file: APP.vault.getFileByPath('Note.md')! })
    await compose({ selection: passage })
    await select({ ...passage, file: APP.vault.getFileByPath('Note.md')! })
    await select(null)
    expect(held()).toMatchObject([{ content: 'a passage' }])
  })

  it('is seen once on the message that is sent at once', async () => {
    const { sent, compose } = await chatWindow()
    await compose({ selection: passage, text: 'Why?', send: true })
    const element = document.createElement('div')
    const { content, mentionables } = sent[0]!
    await act(async () =>
      createRoot(element).render(<UserMessageCard snapshot={{ content, text: '', mentionables, selectedSkills: [] }} onClick={() => {}} />),
    )
    expect(element.textContent!.match(/Note\.md/g)).toHaveLength(1)
    expect(element.textContent).toContain('Why?')
  })
})
