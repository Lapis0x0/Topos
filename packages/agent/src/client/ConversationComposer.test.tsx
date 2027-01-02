// @vitest-environment happy-dom
import type { LexicalEditor } from 'lexical'
import { act, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Context } from '@topos/cordis'
import { Observable } from '@topos/core/client'
import { editorStateToPlainText } from '../components/chat-view/chat-input/utils/editor-state-to-plain-text.ts'
import { DEFAULT_ASSISTANT_SETTINGS } from '../core/assistants/types.ts'
import type { App } from '../platform/app.ts'
import { Modals } from '../platform/modals.ts'
import type { ChatUserMessage } from '../types/chat.ts'
import { ConversationComposer, type ConversationComposerProps } from './ConversationComposer.tsx'
import type { SendOptions } from './embedded.ts'

vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
HTMLElement.prototype.showPopover ??= () => {}

const values = new Observable({})
const app = () =>
  ({
    modals: new Modals(),
    assistants: new Observable(DEFAULT_ASSISTANT_SETTINGS),
    workspace: {
      getActiveFile: () => null,
      onActiveFileChange: () => () => {},
      openableExtensions: () => [],
      onNoteSelection: () => {
        throw new Error('what is selected is for the window around it to tell')
      },
    },
    vault: { getFiles: () => [], getFolders: () => [], getFileByPath: () => null, onChange: () => () => {} },
  }) as unknown as App
const ctx = {
  i18n: { version: new Observable(0), locale: new Observable('en'), t: (key: string) => key },
  config: { values: () => values, get: (_: string, defaults: object) => defaults },
  agent: { createApp: app },
} as unknown as Context

const models = new Map([['topos', [{ id: 'p/m', label: 'M', reasoningEfforts: [] }]]])
let root: ReturnType<typeof createRoot> | undefined
afterEach(async () => {
  await act(async () => root?.unmount())
  document.body.replaceChildren()
})

async function composer(props: Partial<ConversationComposerProps>, startsIn = 'agent') {
  const submit = vi.fn(async (_message: ChatUserMessage, _options: SendOptions) => true)
  const conversation = {
    state: new Observable({ hasMessages: false, running: false }),
    effort: new Observable(null),
    scope: { subscribeToModelCatalog: () => () => {}, getModelCatalogSnapshot: () => models, warmModelCatalog: async () => {} },
    setMode: () => {},
    skills: async () => [],
    nameOf: () => () => 'Note.md',
    submit,
  } as unknown as ConversationComposerProps['conversation']
  function Window() {
    const [mode, setMode] = useState(startsIn)
    return <ConversationComposer ctx={ctx} conversation={conversation} mode={mode} onModeChange={setMode} {...props} />
  }
  const element = document.body.appendChild(document.createElement('div'))
  const settle = (work: () => void) =>
    act(async () => {
      work()
      await new Promise((done) => setTimeout(done, 20))
    })
  await settle(() => (root = createRoot(element)).render(<Window />))
  const query = <T extends HTMLElement>(selector: string) => element.querySelector<T>(selector)!
  const write = (text: string) => {
    const box = query('[contenteditable="true"]') as HTMLElement & { __lexicalEditor: LexicalEditor }
    const editor = box.__lexicalEditor
    const node = (type: string, more: object) => ({ type, version: 1, ...more })
    const textNode = node('text', { text, detail: 0, format: 0, mode: 'normal', style: '' })
    const paragraph = node('paragraph', { children: [textNode], direction: null, format: '', indent: 0 })
    const state = { root: node('root', { children: [paragraph], direction: null, format: '', indent: 0 }) }
    editor.setEditorState(editor.parseEditorState(JSON.stringify(state)))
  }
  return {
    element,
    submit,
    write: (text: string) => settle(() => write(text)),
    send: () => settle(() => query('.topos-agent-chat-user-input-submit-button-circle').click()),
    choose: async (mode: string) => {
      await settle(
        () => void query('.topos-agent-chat-mode-select').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })),
      )
      await settle(() => query(`[role="menuitemradio"][data-mode="${mode}"]`).click())
    },
  }
}

describe('the input box of an embedded conversation', () => {
  it('sends what is written, with what the window around it adds, and is empty again', async () => {
    const onSent = vi.fn()
    const selection = { path: 'Note.md', content: 'a passage', startLine: 1, endLine: 1 }
    const { element, submit, write, send } = await composer({ onSent, context: () => ({ selection, context: 'at the end' }) })
    await write('Why?')
    await send()
    expect(submit).toHaveBeenCalledOnce()
    const [message, options] = submit.mock.calls[0]!
    expect(editorStateToPlainText(message.content)).toBe('Note.md Why?')
    expect(message.mentionables).toMatchObject([{ type: 'block', content: 'a passage' }])
    expect(options).toMatchObject({ mode: 'agent', context: 'at the end' })
    expect(onSent).toHaveBeenCalledOnce()
    expect(element.querySelector('[contenteditable="true"]')!.textContent).toBe('')
  })

  it('leaves what is written in a mode of the window to the window', async () => {
    const onSubmitExtra = vi.fn()
    const extraModes = [{ id: 'continue', label: 'Continue', placeholder: 'Go on', allowEmpty: true }]
    const { element, submit, send, choose } = await composer({ extraModes, onSubmitExtra })
    await send()
    expect(submit).not.toHaveBeenCalled()
    await choose('continue')
    expect(element.textContent).toContain('Go on')
    await send()
    expect(onSubmitExtra).toHaveBeenCalledWith('continue', '')
    expect(submit).not.toHaveBeenCalled()
  })

  it('asks before everything is approved, within itself', async () => {
    const { element, choose, write, send, submit } = await composer({})
    await choose('agent-yolo')
    expect(element.querySelector('dialog')).not.toBeNull()
    await write('Go')
    await send()
    expect(submit.mock.calls[0]![1].mode).toBe('agent')
  })
})
