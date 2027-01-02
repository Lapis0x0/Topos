// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'
import { Service, type Context } from '@topos/cordis'
import { updateConfig, WRITING_CONFIG } from './config.ts'
import { closeEditors, editor, settle } from './testing/index.ts'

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

/** A chat that only notes what it is handed. */
async function chat({ root }: Editor): Promise<unknown[]> {
  const drafts: unknown[] = []
  class Chat extends Service {
    constructor(ctx: Context) {
      super(ctx, 'agent')
    }
    compose(draft: unknown) {
      drafts.push(draft)
    }
  }
  await root.use(Chat)
  return drafts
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
  it('opens on the trigger in an empty line, which does not stay in the note', async () => {
    const it = await editor('Some text about ants.\n\n|')
    typeAt(it)
    await settle()
    expect(panel(it)).not.toBeNull()
    expect(it.text()).toBe('Some text about ants.\n\n|')
    await send(it, 'What is this about?')
    expect(it.models.last).toMatchObject({ model: 'writing' })
    expect(it.models.last.system).toContain('ants')
    await it.models.last.say('About ants.')
    await it.models.last.end()
    await settle()
    expect(panel(it)!.textContent).toContain('About ants.')
    done(it, 'insert')
    expect(it.view.state.doc.toString()).toContain('About ants.')
  })

  it('does not open in the middle of a line, nor when it is off', async () => {
    const it = await editor('mail me|')
    typeAt(it)
    await settle()
    expect(panel(it)).toBeNull()
    const off = await editor('|', { quickAskEnabled: false })
    typeAt(off)
    await settle()
    expect(panel(off)).toBeNull()
  })

  it('stops an answer with the first Escape and closes with the next, giving the focus back', async () => {
    const it = await editor('|')
    typeAt(it)
    await settle()
    await send(it, 'Why?')
    const { signal } = it.models.last
    it.press('Escape')
    await settle()
    expect(signal!.aborted).toBe(true)
    expect(panel(it)).not.toBeNull()
    it.press('Escape')
    await settle()
    expect(panel(it)).toBeNull()
    expect(it.view.hasFocus).toBe(true)
  })

  it('hands the selection to the chat only where there is one that takes it', async () => {
    const it = await editor('One. Two.', { selectionActions: [{ ...SHORTEN, id: 'chat', mode: 'chat-input' }] })
    select(it, 'Two.')
    const available = () => it.root.actions.get('writing.selection.chat')!.available!({ targets: [] } as never)
    expect(available()).toBe(false)
    const drafts = await chat(it)
    expect(available()).toBe(true)
    await it.root.actions.run('writing.selection.chat')
    await settle()
    expect(drafts).toMatchObject([{ text: 'Make it shorter', send: false, selection: { content: 'Two.', startLine: 1, endLine: 1 } }])
  })

  it('takes what was asked and answered along to a new conversation, without sending it', async () => {
    const it = await editor('|')
    const drafts = await chat(it)
    typeAt(it)
    await settle()
    await send(it, 'Why two?')
    await it.models.last.say('Because.')
    await it.models.last.end()
    await settle()
    done(it, 'chat')
    await settle()
    expect(panel(it)).toBeNull()
    expect(drafts).toMatchObject([{ newConversation: true }])
    const [draft] = drafts as { text: string; send?: boolean }[]
    expect(draft!.text).toMatch(/Why two\?[^]*Because\./)
    expect(draft!.send).toBeUndefined()
  })
})
