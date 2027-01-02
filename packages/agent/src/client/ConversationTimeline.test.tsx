// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Context } from '@topos/cordis'
import { Observable } from '@topos/core/client'
import type { App } from '../platform/app.ts'
import { Modals } from '../platform/modals.ts'
import { ToolCallResponseStatus } from '../types/tool-call.types.ts'
import { ConversationTimeline } from './ConversationTimeline.tsx'
import type { EmbeddedConversation } from './embedded.ts'

vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
HTMLElement.prototype.showPopover ??= () => {}

const values = new Observable({})
const app = () =>
  ({ modals: new Modals(), workspace: { getActiveFile: () => null }, vault: {}, renderMarkdown: () => () => {} }) as unknown as App
const ctx = {
  i18n: { version: new Observable(0), locale: new Observable('en'), t: (key: string) => key },
  config: { values: () => values, get: (_: string, defaults: object) => defaults },
  agent: { createApp: app },
} as unknown as Context
const sessionRef = { runtimeId: 'topos', nativeSessionId: 's' } as const
const approveTool = vi.fn(async () => ({ kind: 'handled' }))

const user = { role: 'user', id: 'u', content: null, promptContent: 'Change it', mentionables: [] }
const tool = {
  role: 'tool',
  id: 't',
  toolCalls: [
    {
      request: { id: 'c', name: 'bash', arguments: { kind: 'complete', value: {} } },
      response: { status: ToolCallResponseStatus.PendingApproval },
    },
  ],
}
const answer = { role: 'assistant', id: 'a', content: 'It is done.', metadata: { generationState: 'completed' } }

let root: ReturnType<typeof createRoot> | undefined
afterEach(async () => {
  await act(async () => root?.unmount())
  document.body.replaceChildren()
})

/** The timeline in an element of its own, showing `messages`. */
async function timeline(messages: object[], runState: string, onInsert?: (markdown: string) => void) {
  const conversation = {
    scope: { chatRuntimeActions: { approveTool } },
    snapshot: new Observable({ surfaceId: 'x', runtimeId: 'topos', messages, compactionBoundaries: [], sessionRef, runState, error: null }),
  }
  const element = document.body.appendChild(document.createElement('div'))
  await act(async () => {
    root = createRoot(element)
    root.render(<ConversationTimeline ctx={ctx} conversation={conversation as unknown as EmbeddedConversation} onInsert={onInsert} />)
  })
  return element
}

describe('the timeline of an embedded conversation', () => {
  it('asks for approval, and opens the other ways to approve within itself', async () => {
    const element = await timeline([user, tool], 'waiting_for_approval')
    const more = element.querySelector<HTMLElement>('.topos-agent-split-button-toggle')!
    await act(async () => void more.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })))
    const item = element.querySelector<HTMLElement>('[role="menuitem"]')
    expect(item).not.toBeNull()
    await act(async () => item!.click())
    expect(approveTool).toHaveBeenCalledWith({ conversation: sessionRef, toolCallId: 'c', allowForConversation: true })
  })

  it('keeps the focus when the button that has it goes, and lets it go to what is pressed elsewhere', async () => {
    const element = await timeline([user, tool], 'waiting_for_approval')
    const left = vi.fn()
    element.addEventListener('focusout', left)
    const button = element.querySelector<HTMLElement>('.topos-agent-split-button-primary')!
    const gone = () => button.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: null }))
    gone()
    expect(left).not.toHaveBeenCalled()
    await Promise.resolve()
    expect(element.contains(document.activeElement)).toBe(true)
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    gone()
    expect(left).toHaveBeenCalledOnce()
  })

  it('offers to insert an answer only where there is a caret for it, and never to ask again', async () => {
    const labels = (element: HTMLElement) =>
      [...element.querySelectorAll('.topos-agent-assistant-message-actions button')].map((button) => button.getAttribute('aria-label'))
    expect(labels(await timeline([user, answer], 'completed'))).toEqual(['Copy message'])
    const onInsert = vi.fn()
    const element = await timeline([user, answer], 'completed', onInsert)
    expect(labels(element)).toEqual(['Insert / Replace at cursor', 'Copy message'])
    await act(async () => element.querySelector<HTMLElement>('.topos-agent-assistant-message-actions button')!.click())
    expect(onInsert).toHaveBeenCalledWith('It is done.')
  })
})
