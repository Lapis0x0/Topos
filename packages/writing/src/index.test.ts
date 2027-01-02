// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Context, Service } from '@topos/cordis'
import { Actions, Addresses, Config, Dialogs, I18n, Notifications, PendingEditsClient, Vault, Views, Workspace } from '@topos/core/client'
import { MemoryFileSystem, loadAndUnload } from '@topos/core/testing'
import { createTextEditor, MarkdownFiles, MarkdownService } from '@topos/markdown/client'
import { updateConfig, type WritingConfig } from './config.ts'
import { writingClient } from './index.ts'
import { FakeModels } from './testing.ts'

class StubRemote extends Service {
  constructor(ctx: Context) {
    super(ctx, 'remote')
  }

  service() {
    return { all: async () => ({}) }
  }

  subscribe() {
    return () => {}
  }

  fileUrl(path: string) {
    return path
  }
}

const settle = async () => {
  for (let i = 0; i < 5; i++) await new Promise((done) => setTimeout(done, 0))
}

async function app() {
  const root = new Context()
  await root.use((ctx: Context) => {
    ctx.use(MemoryFileSystem, {})
    ctx.use(I18n, { locale: 'en' })
    ctx.use(StubRemote)
    ctx.use(Views)
    ctx.use(Addresses)
    ctx.use(Vault)
    ctx.use(Config)
    ctx.use(Workspace, { clientKind: 'test' })
    ctx.use(Dialogs)
    ctx.use(Notifications)
    ctx.use(Actions)
    ctx.use(MarkdownService)
    ctx.use(MarkdownFiles)
    ctx.use(PendingEditsClient)
    ctx.use(FakeModels)
  })
  await settle()
  return root
}

const open: { dispose(): void }[] = []
afterEach(() => {
  for (const editor of open.splice(0)) editor.dispose()
  document.body.replaceChildren()
  vi.useRealTimers()
})

/** An editor with the writing plugin, the caret where `|` is in `text`. */
async function editor(text: string, config: Partial<WritingConfig> = {}) {
  const root = await app()
  await root.use(writingClient)
  await updateConfig(root, config)
  const parent = document.body.appendChild(document.createElement('div'))
  const mounted = createTextEditor(root, { parent, text: text.replace('|', ''), sourcePath: 'notes/质能方程.md' })
  open.push(mounted)
  const { view } = mounted.editor
  view.dispatch({ selection: { anchor: text.includes('|') ? text.indexOf('|') : text.length } })
  view.focus()
  const press = (key: string, init: KeyboardEventInit = {}) => {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })
    view.contentDOM.dispatchEvent(event)
    return event.defaultPrevented
  }
  return {
    root,
    view,
    press,
    models: root.get('models') as unknown as FakeModels,
    complete: () => press('Tab', { shiftKey: true }),
    gray: () => view.dom.querySelector('.topos-writing-suggestion [data-part="text"]')?.textContent ?? null,
    text: () => {
      const { doc, selection } = view.state
      return `${doc.sliceString(0, selection.main.head)}|${doc.sliceString(selection.main.head)}`
    },
    type: (insert: string) => {
      const { head } = view.state.selection.main
      view.dispatch({ changes: { from: head, insert }, selection: { anchor: head + insert.length }, userEvent: 'input.type' })
    },
    notices: () => root.notifications.list.getSnapshot(),
  }
}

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
    const { complete, models, gray } = await editor('提出了|', { completionTimeoutMs: 40 })
    complete()
    await settle()
    await models.last.say('相对')
    await vi.waitFor(() => expect(models.last.signal!.aborted).toBe(true))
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

  it('says where to choose a model when there is none', async () => {
    const { complete, models, notices } = await editor('提出了|')
    models.configured = false
    complete()
    expect(notices()).toMatchObject([{ action: { id: 'writing.models' } }])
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
