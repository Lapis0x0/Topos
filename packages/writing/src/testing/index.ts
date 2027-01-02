import type { ComposeDraft, EmbeddedConversation, EmbeddedMessage } from '@topos/agent/client'
import { Context, Service } from '@topos/cordis'
import {
  Actions,
  Addresses,
  Config,
  Dialogs,
  I18n,
  Notifications,
  Observable,
  PendingEditsClient,
  Settings,
  Vault,
  Views,
  Workspace,
} from '@topos/core/client'
import { MemoryFileSystem } from '@topos/core/testing'
import { createTextEditor, MarkdownFiles, MarkdownService } from '@topos/markdown/client'
import { updateConfig, type WritingConfig } from '../config.ts'
import { writingClient } from '../index.ts'
import { Models, type ModelRef, type TextRequest } from '@topos/models/client'

/** A model whose answers the test writes, piece by piece. */
export class FakeModels extends Models {
  configured = true
  readonly requests: (TextRequest & { say(text: string): Promise<void>; end(): Promise<void>; fail(error: Error): Promise<void> })[] = []

  get last() {
    return this.requests.at(-1)!
  }

  resolve(): ModelRef | null {
    return this.configured ? { provider: 'fake', model: 'fake' } : null
  }

  async *stream(request: TextRequest): AsyncIterable<string> {
    const queue: (string | Error | null)[] = []
    let wake = () => {}
    const put = async (item: string | Error | null) => {
      queue.push(item)
      wake()
      // let what reads the stream have it
      for (let i = 0; i < 5; i++) await Promise.resolve()
      await new Promise((done) => setTimeout(done, 0))
    }
    this.requests.push({ ...request, say: put, end: () => put(null), fail: put })
    request.signal?.addEventListener('abort', () => void put(new DOMException('aborted', 'AbortError')))
    for (;;) {
      if (queue.length === 0) await new Promise<void>((resolve) => (wake = resolve))
      const item = queue.shift()
      if (item === null) return
      if (item instanceof Error) throw item
      if (item) yield item
    }
  }
}

/** The agent as far as writing asks of it. What a conversation does, the test says. */
export class FakeAgent extends Service {
  readonly drafts: ComposeDraft[] = []
  readonly conversations: ReturnType<typeof fakeConversation>[] = []

  constructor(ctx: Context) {
    super(ctx, 'agent')
  }

  compose(draft: ComposeDraft): void {
    this.drafts.push(draft)
  }

  embed(): EmbeddedConversation {
    const conversation = fakeConversation()
    this.conversations.push(conversation)
    return conversation
  }
}

function fakeConversation() {
  const state = new Observable({ hasMessages: false, running: false })
  const sent: EmbeddedMessage[] = []
  const did: string[] = []
  return {
    state,
    sent,
    /** What was called, in order. */
    did,
    refuse: undefined as Error | undefined,
    send(message: EmbeddedMessage) {
      if (this.refuse) return Promise.reject(this.refuse)
      sent.push(message)
      state.set({ hasMessages: true, running: true })
      return Promise.resolve()
    },
    stop() {
      did.push('stop')
      state.set({ hasMessages: true, running: false })
    },
    openInChat: () => void did.push('openInChat'),
    dispose: () => void did.push('dispose'),
  }
}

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

export const settle = async () => {
  for (let i = 0; i < 5; i++) await new Promise((done) => setTimeout(done, 0))
}

export async function app() {
  const root = new Context()
  await root.use((ctx: Context) => {
    ctx.use(MemoryFileSystem, {})
    ctx.use(I18n, { locale: 'en' })
    ctx.use(StubRemote)
    ctx.use(Views)
    ctx.use(Addresses)
    ctx.use(Vault)
    ctx.use(Config)
    ctx.use(Settings)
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
/** An editor with the writing plugin, the caret where `|` is in `text`. */
export async function editor(text: string, config: Partial<WritingConfig> = {}) {
  const root = await app()
  await root.use(writingClient)
  await updateConfig(root, config)
  const parent = document.body.appendChild(document.createElement('div'))
  parent.dataset.viewAddress = 'notes/质能方程.md'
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

/** To be called after each test. */
export function closeEditors(): void {
  for (const editor of open.splice(0)) editor.dispose()
  document.body.replaceChildren()
}
