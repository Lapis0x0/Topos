// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { updateConfig, WRITING_CONFIG } from './config.ts'
import { composer } from './testing/agent-client.ts'
import { closeEditors, editor, FakeAgent, settle } from './testing/index.ts'

vi.mock('@topos/agent/client', () => import('./testing/agent-client.ts'))

afterEach(closeEditors)

type Editor = Awaited<ReturnType<typeof editor>>

/** Select `text`, as one does with the mouse. */
function select({ view }: Editor, text: string): void {
  // with the focus, happy-dom answers a new selection while the editor is still setting it
  view.contentDOM.blur()
  const from = view.state.doc.toString().indexOf(text)
  view.dispatch({ selection: { anchor: from, head: from + text.length } })
  view.focus()
}

const panel = ({ view }: Editor) => view.dom.querySelector<HTMLElement>('.topos-writing-panel')
const done = (it: Editor, what: string) => it.view.dom.querySelector<HTMLElement>(`[data-do="${what}"]`)!.click()

/** The `@` key, as the browser hands it to the editor. */
function typeAt({ view, type }: Editor): void {
  const event = new InputEvent('beforeinput', { inputType: 'insertText', data: '@', bubbles: true, cancelable: true })
  if (view.contentDOM.dispatchEvent(event)) type('@')
}

/** Type into the field of the panel and send it. */
async function send(it: Editor, text: string): Promise<void> {
  const field = panel(it)!.querySelector('textarea')!
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field, text)
  field.dispatchEvent(new Event('input', { bubbles: true }))
  await settle()
  field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
  await settle()
}

/** The editor again, with an agent beside it. */
async function withAgent(...args: Parameters<typeof editor>) {
  const it = await editor(...args)
  await it.root.use(FakeAgent)
  return Object.assign(it, { agent: it.root.get('agent') as unknown as FakeAgent })
}

const SHORTEN = { id: 'shorten', label: 'Shorten', instruction: 'Make it shorter', mode: 'rewrite' as const, enabled: true }

describe('a rewrite', () => {
  const shortening = async () => {
    const it = await editor('One. A long sentence. End.', { selectionActions: [SHORTEN] })
    select(it, 'A long sentence.')
    void it.root.actions.run('writing.selection.shorten')
    await settle()
    return it
  }

  // accepting and rejecting need a layout for their buttons: see e2e/tests/writing.spec.ts
  it('shows the new text and leaves the note as it is', async () => {
    const it = await shortening()
    expect(it.models.last).toMatchObject({ model: 'writing' })
    expect(JSON.stringify(it.models.last.messages)).toContain('Make it shorter')
    await it.models.last.say('Short.')
    await it.models.last.end()
    await settle()
    expect(it.view.dom.querySelector('.topos-writing-candidate')?.textContent).toBe('Short.')
    expect(it.view.state.doc.toString()).toBe('One. A long sentence. End.')
  })

  it('stops the request on Escape, and says so when the model fails', async () => {
    const it = await shortening()
    const { signal } = it.models.last
    it.press('Escape')
    expect(signal!.aborted).toBe(true)
    select(it, 'A long sentence.')
    void it.root.actions.run('writing.selection.shorten')
    await settle()
    await it.models.last.fail(new Error('busy'))
    await settle()
    expect(it.notices().at(-1)!.message).toContain('busy')
    expect(it.view.state.doc.toString()).toBe('One. A long sentence. End.')
  })
})

describe('the actions on a selection', () => {
  const ids = ({ root }: Editor) =>
    root.actions.list
      .getSnapshot()
      .map(({ id }) => id)
      .filter((id) => id.startsWith('writing.selection.'))

  it('are commands, which follow the settings', async () => {
    const it = await editor('text')
    expect(ids(it)).toContain('writing.selection.explain')
    await updateConfig(it.root, { selectionActions: [SHORTEN] })
    expect(ids(it)).toContain('writing.selection.shorten')
    await updateConfig(it.root, { selectionEnabled: false })
    expect(ids(it)).toEqual([])
  })

  it('keep what the settings file has beside what is changed', async () => {
    const it = await editor('text')
    await it.root.config.update(WRITING_CONFIG, { ofAnotherVersion: 1 })
    await updateConfig(it.root, { idleEnabled: true })
    expect(it.root.config.values(WRITING_CONFIG).getSnapshot()).toMatchObject({ ofAnotherVersion: 1, idleEnabled: true })
  })
})

describe('Quick Ask', () => {
  const choose = async (act: (props: NonNullable<typeof composer.props>) => void) => {
    act(composer.props!)
    await settle()
  }

  it('opens on the trigger in an empty line, and asks with the text around it', async () => {
    const it = await withAgent('Some text about ants.\n\n|')
    typeAt(it)
    await settle()
    expect(it.text()).toBe('Some text about ants.\n\n|')
    expect(composer.props).toMatchObject({ mode: 'ask', extraModes: [{ id: 'continue', allowEmpty: true }] })
    await send(it, 'What is this about?')
    const [conversation] = it.agent.conversations
    expect(conversation!.sent).toMatchObject([{ text: 'What is this about?', mode: 'ask', modelId: 'fake/fake' }])
    expect(conversation!.sent[0]!.context).toContain('ants')
    expect(conversation!.sent[0]!.selection).toBeUndefined()
  })

  it('does not open in the middle of a line, nor when it is off', async () => {
    const it = await withAgent('mail me|')
    typeAt(it)
    await settle()
    expect(panel(it)).toBeNull()
    const off = await withAgent('|', { quickAskEnabled: false })
    typeAt(off)
    await settle()
    expect(panel(off)).toBeNull()
  })

  it('only continues without the agent, which the actions that ask need too', async () => {
    const it = await editor('One. Two.\n\n|')
    typeAt(it)
    await settle()
    // no agent, so the input is not the chat's
    expect(panel(it)!.querySelector('textarea')!.placeholder).toMatch(/^Leave empty/)
    it.press('Escape')
    await settle()
    select(it, 'Two.')
    const available = () => it.root.actions.get('writing.selection.explain')!.available!({ targets: [] } as never)
    expect(available()).toBe(false)
    await it.root.use(FakeAgent)
    expect(available()).toBe(true)
  })

  it('lets the chosen assistant act, and remembers both choices', async () => {
    const it = await withAgent('|')
    typeAt(it)
    await settle()
    await choose(({ onModeChange }) => onModeChange('agent'))
    await choose(({ onAssistantChange }) => onAssistantChange!('editor'))
    await send(it, 'Tidy this note')
    expect(it.agent.conversations[0]!.sent).toMatchObject([{ mode: 'agent', assistantId: 'editor' }])
    it.press('Escape')
    it.press('Escape')
    await settle()
    typeAt(it)
    await settle()
    expect(composer.props).toMatchObject({ mode: 'agent', assistantId: 'editor' })
  })

  it('stops the agent with the first Escape and closes with the next, giving the focus back', async () => {
    const it = await withAgent('|')
    typeAt(it)
    await settle()
    await send(it, 'Why?')
    const { did } = it.agent.conversations[0]!
    it.press('Escape')
    await settle()
    expect(did).toEqual(['stop'])
    expect(panel(it)).not.toBeNull()
    it.press('Escape')
    await settle()
    expect(panel(it)).toBeNull()
    expect(did).toEqual(['stop', 'dispose'])
    expect(it.view.hasFocus).toBe(true)
  })

  it('goes on in the chat with the same conversation', async () => {
    const it = await withAgent('|')
    typeAt(it)
    await settle()
    await send(it, 'Why?')
    done(it, 'chat')
    await settle()
    expect(panel(it)).toBeNull()
    // in this order: what is open in the chat is not stopped when the window goes
    expect(it.agent.conversations[0]!.did).toEqual(['openInChat', 'dispose'])
  })

  it('leaves the first Escape to a menu that is open in it', async () => {
    const it = await withAgent('|')
    typeAt(it)
    await settle()
    const menu = panel(it)!.appendChild(document.createElement('div'))
    menu.setAttribute('role', 'menu')
    it.press('Escape')
    await settle()
    expect(panel(it)).not.toBeNull()
    menu.remove()
    it.press('Escape')
    await settle()
    expect(panel(it)).toBeNull()
  })

  it('remembers the model that was chosen as the one for writing', async () => {
    const it = await withAgent('|')
    typeAt(it)
    await settle()
    await choose(({ onModelChange }) => onModelChange!('fake/org/other'))
    expect(it.root.config.values('models').getSnapshot()).toMatchObject({ defaults: { writing: { provider: 'fake', model: 'org/other' } } })
  })

  it('hands the selection to the chat', async () => {
    const it = await withAgent('One. Two.', { selectionActions: [{ ...SHORTEN, id: 'chat', mode: 'chat-input' }] })
    select(it, 'Two.')
    await it.root.actions.run('writing.selection.chat')
    await settle()
    expect(it.agent.drafts).toMatchObject([
      { text: 'Make it shorter', send: false, selection: { content: 'Two.', startLine: 1, endLine: 1 } },
    ])
  })
})
