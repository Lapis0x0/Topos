// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { loadAndUnload } from '@topos/core/testing'
import { writingClient } from './index.ts'
import { app, closeEditors, editor, settle } from './testing/index.ts'

vi.mock('@topos/agent/client', () => import('./testing/agent-client.ts'))

afterEach(() => {
  closeEditors()
  vi.useRealTimers()
})

describe('the writing plugin', () => {
  it('leaves no trace when unloaded', async () => {
    const root = await app()
    const { before, loaded, after } = await loadAndUnload(root, writingClient)
    expect(loaded['service:actions']).toContain('writing.complete')
    expect(loaded['service:markdown']).toContain('writing')
    expect(after).toEqual(before)
  })
})

describe('tab completion', () => {
  it('asks on Shift+Tab with the text around the caret and the title, without reasoning', async () => {
    const { complete, models } = await editor('爱因斯坦提出了|，改变了物理学。')
    expect(complete()).toBe(true)
    await settle()
    expect(models.last).toMatchObject({ model: 'completion', reasoning: 'off' })
    const { content } = models.last.messages[0]!
    expect(content).toContain('File title:\n质能方程')
    expect(content).toContain('<text_before_cursor>\n爱因斯坦提出了\n')
    expect(content).toContain('<text_after_cursor>\n，改变了物理学。\n')
  })

  it('shows the text as it comes, in the same element, and takes it on Tab', async () => {
    const { complete, models, gray, press, text, view } = await editor('爱因斯坦提出了|')
    complete()
    await settle()
    expect(view.dom.querySelectorAll('[data-status]')).toHaveLength(3)
    await models.last.say('相对')
    const element = view.dom.querySelector('.topos-writing-suggestion')
    await models.last.say('论<next_sugg')
    expect(gray()).toBe('相对论')
    expect(view.dom.querySelector('.topos-writing-suggestion')).toBe(element)
    await models.last.say('estion/>质能方程')
    expect(press('Tab')).toBe(true)
    expect(text()).toBe('爱因斯坦提出了相对论|')
    expect(gray()).toBeNull()
    expect(models.last.signal!.aborted).toBe(true)
  })

  it('goes through the candidates with the arrows', async () => {
    const { complete, models, gray, press, text } = await editor('提出了|')
    complete()
    await settle()
    await models.last.say('甲<next_suggestion/>乙<next_suggestion/>丙')
    await models.last.end()
    press('ArrowDown')
    expect(gray()).toBe('乙')
    press('ArrowUp')
    press('ArrowUp')
    expect(gray()).toBe('丙')
    press('Tab')
    expect(text()).toBe('提出了丙|')
  })

  it.each([
    ['Escape', {}],
    ['Backspace', {}],
    ['Tab', { shiftKey: true }],
  ])('is turned down with %s, which does nothing else', async (key, init) => {
    const { complete, models, gray, press, text } = await editor('提出了|')
    complete()
    await settle()
    await models.last.say('甲')
    press(key, init)
    expect(gray()).toBeNull()
    expect(text()).toBe('提出了|')
    expect(models.requests).toHaveLength(1)
    expect(models.last.signal!.aborted).toBe(true)
  })

  it('stops as soon as the caret moves or the person types', async () => {
    const { complete, models, gray, view, type } = await editor('提出了|')
    complete()
    await settle()
    await models.last.say('甲')
    view.dispatch({ selection: { anchor: 1 } })
    expect(gray()).toBeNull()
    expect(models.last.signal!.aborted).toBe(true)
    view.dispatch({ selection: { anchor: 3 } })
    complete()
    await settle()
    await models.last.say('乙')
    type('字')
    expect(gray()).toBeNull()
    expect(models.last.signal!.aborted).toBe(true)
  })

  it('leaves Tab and Shift+Tab to indentation where they indent', async () => {
    const list = await editor('- 一\n  - |')
    expect(list.complete()).toBe(true)
    expect(list.text()).toBe('- 一\n- |')
    list.type('二')
    list.press('Tab')
    expect(list.text()).toBe('- 一\n\t- 二|')
    expect(list.models.requests).toHaveLength(0)
    list.complete()
    await settle()
    expect(list.models.requests).toHaveLength(1)
    expect(list.text()).toBe('- 一\n\t- 二|')
  })

  const CODE = '```py\ndef f():\n    |\n```'

  it('completes a line of code that has only its indentation, after it, as one step to undo', async () => {
    const it = await editor(CODE)
    it.complete()
    await settle()
    expect(it.text()).toBe(CODE)
    // the model may begin with the indentation that is there
    await it.models.last.say('    x = 1\n    return x')
    it.press('Tab')
    expect(it.text()).toBe('```py\ndef f():\n    x = 1\n    return x|\n```')
    it.press('z', { ctrlKey: true })
    expect(it.text()).toBe(CODE)
  })

  it('puts it after all of the indentation, wherever in it the caret is', async () => {
    const it = await editor('> ```\n>   |  \n> ```')
    it.complete()
    await settle()
    await it.models.last.say('a')
    it.press('Tab')
    expect(it.text()).toBe('> ```\n>     a|\n> ```')
  })

  it('takes such a line out a level when there is nothing to complete it with', async () => {
    const off = await editor(CODE, { completionEnabled: false })
    expect(off.complete()).toBe(true)
    expect(off.text()).toBe('```py\ndef f():\n  |\n```')
    const none = await editor(CODE)
    none.models.configured = false
    expect(none.complete()).toBe(true)
    expect(none.text()).toBe('```py\ndef f():\n  |\n```')
    expect(none.notices()).toHaveLength(0)
  })

  it.each([
    ['before the text of a line of code', '```\n    |x\n```', '```\n  |x\n```'],
    ['outside of code', '- a\n\n    |', '- a\n\n  |'],
  ])('still takes a line out a level %s', async (_, before, after) => {
    const it = await editor(before)
    it.complete()
    expect(it.text()).toBe(after)
    expect(it.models.requests).toHaveLength(0)
  })

  it('leaves the keys alone while several lines are selected or a word is composed', async () => {
    const { view, complete, press, models } = await editor('- 一\n  - 二|')
    press('Tab', { shiftKey: true, isComposing: true })
    // happy-dom tells of a selection while it is being made, which no browser does
    view.contentDOM.blur()
    view.dispatch({ selection: { anchor: 4, head: view.state.doc.length } })
    complete()
    await settle()
    expect(models.requests).toHaveLength(0)
  })

  it('follows the key the person chose', async () => {
    const { root, complete, press, models } = await editor('提出了|')
    root.actions.overrides.set({ 'writing.complete': 'Alt+/' })
    complete()
    await settle()
    expect(models.requests).toHaveLength(0)
    press('/', { altKey: true })
    await settle()
    expect(models.requests).toHaveLength(1)
  })

  it('tries once more when nothing came in time, and says so if that fails too', async () => {
    const { complete, models, gray, notices } = await editor('提出了|', { completionTimeoutMs: 20 })
    complete()
    await vi.waitFor(() => expect(models.requests).toHaveLength(2))
    await vi.waitFor(() => expect(notices()).toHaveLength(1))
    expect(models.requests).toHaveLength(2)
    expect(gray()).toBeNull()
  })

  it('keeps what had come when the time is up', async () => {
    const { complete, models, gray } = await editor('提出了|', { completionTimeoutMs: 1000 })
    complete()
    await settle()
    await models.last.say('相对')
    await vi.waitFor(() => expect(models.last.signal!.aborted).toBe(true), 3000)
    await settle()
    expect(gray()).toBe('相对')
    expect(models.requests).toHaveLength(1)
  })

  it('does not try again once turned down', async () => {
    const { complete, models, press } = await editor('提出了|')
    complete()
    await settle()
    press('Escape')
    await settle()
    expect(models.requests).toHaveLength(1)
  })

  it('says so when the model answers with nothing, unless turned down', async () => {
    const { complete, models, press, notices } = await editor('提出了|')
    complete()
    await settle()
    press('Escape')
    await settle()
    expect(notices()).toHaveLength(0)
    complete()
    await settle()
    await models.last.end()
    await vi.waitFor(() => expect(notices()).toHaveLength(1))
  })

  it('says where to choose a model when there is none', async () => {
    const { complete, models, notices } = await editor('提出了|')
    models.configured = false
    complete()
    expect(notices()).toMatchObject([{ action: { id: 'models.settings' } }])
  })

  it('escapes tags in prose, not in code', async () => {
    const prose = await editor('写作|')
    prose.complete()
    await settle()
    await prose.models.last.say('<b>')
    prose.press('Tab')
    expect(prose.text()).toBe('写作\\<b\\>|')
    const code = await editor('```html\n<p>|\n```')
    code.complete()
    await settle()
    await code.models.last.say('<b>')
    code.press('Tab')
    expect(code.text()).toBe('```html\n<p><b>|\n```')
  })

  it('waits for a rule or a pause only when they are on', async () => {
    const off = await editor('你好|')
    off.type('，')
    await new Promise((done) => setTimeout(done, 30))
    expect(off.models.requests).toHaveLength(0)

    const ruled = await editor('今天天气|', {
      triggers: [{ id: 'x', type: 'string', pattern: '，', enabled: true, acceptMode: 'insert' }],
      triggerDelayMs: 10,
    })
    ruled.type('，')
    await vi.waitFor(() => expect(ruled.models.requests).toHaveLength(1))

    const idle = await editor('今天天气|', { idleEnabled: true, idleDelayMs: 10 })
    idle.type('好')
    await vi.waitFor(() => expect(idle.models.requests).toHaveLength(1))
    idle.type('啊')
    await new Promise((done) => setTimeout(done, 40))
    expect(idle.models.requests).toHaveLength(1)
  })
})
