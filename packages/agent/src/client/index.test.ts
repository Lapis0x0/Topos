// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { Context, Service } from '@topos/cordis'
import {
  Actions,
  Addresses,
  Config,
  Decorations,
  Dialogs,
  I18n,
  Notifications,
  PendingEditsClient,
  Settings,
  Vault,
  Views,
  Workspace,
} from '@topos/core/client'
import { MemoryFileSystem, loadAndUnload } from '@topos/core/testing'
import { MarkdownFiles, MarkdownService } from '@topos/markdown/client'
import { modelsClient } from '@topos/models/client'
import { agentClient } from './index.ts'

class StubRemote extends Service {
  readonly heard = new Map<string, (payload: unknown) => void>()

  constructor(ctx: Context) {
    super(ctx, 'remote')
  }

  service() {
    return { runs: async () => [], all: async () => ({}) }
  }

  subscribe(topic: string, listener: (payload: unknown) => void) {
    this.heard.set(topic, listener)
    return () => this.heard.delete(topic)
  }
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
    ctx.use(Decorations)
    ctx.use(Config)
    ctx.use(Settings)
    ctx.use(Workspace, { clientKind: 'test' })
    ctx.use(Dialogs)
    ctx.use(Notifications)
    ctx.use(Actions)
    ctx.use(MarkdownService)
    ctx.use(MarkdownFiles)
    ctx.use(PendingEditsClient)
    ctx.use(modelsClient)
  })
  for (let i = 0; i < 5; i++) await new Promise((done) => setTimeout(done, 0))
  return root
}

describe('the agent plugin', () => {
  it('leaves no trace when unloaded', async () => {
    const root = await app()
    const { before, loaded, after } = await loadAndUnload(root, agentClient)
    expect(loaded['service:views']).toContain('agent.chat')
    expect(loaded['service:actions']).toContain('agent.open')
    expect(after).toEqual(before)
  })

  it('opens one chat window, in the right dock', async () => {
    const root = await app()
    await root.use(agentClient)
    await root.actions.run('agent.open')
    await root.actions.run('agent.open')
    const { docks } = root.workspace.layout.getSnapshot()
    expect(JSON.stringify(docks.right).match(/"address":"topos:chat"/g)).toHaveLength(1)
    expect(docks.right.collapsed).toBe(false)
    expect(docks.right.size).toBe(360)
  })

  it('brings the chat into sight with what another plugin wants said', async () => {
    const root = await app()
    await root.use(agentClient)
    root.agent.compose({ text: 'Why?' })
    root.agent.compose({ text: 'How?', newConversation: true })
    expect(JSON.stringify(root.workspace.layout.getSnapshot().docks.right).match(/"address":"topos:chat"/g)).toHaveLength(1)
    expect(root.agent.drafts.getSnapshot()).toEqual([{ text: 'Why?' }, { text: 'How?', newConversation: true }])
  })

  it('marks the way to the chat while a conversation waits for the person', async () => {
    const root = await app()
    await root.use(agentClient)
    const marks = root.decorations.watch('topos:chat')
    const stop = marks.subscribe(() => {})
    const runs = (root.remote as unknown as StubRemote).heard.get('agent/runs')!
    await new Promise((done) => setTimeout(done, 0))
    runs([{ conversationId: 'a', runState: 'running' }])
    expect(marks.getSnapshot()).toEqual([])
    runs([{ conversationId: 'a', runState: 'waiting_for_approval' }])
    expect(marks.getSnapshot()).toMatchObject([{ kind: 'dot' }])
    runs([{ conversationId: 'a', runState: 'completed' }])
    expect(marks.getSnapshot()).toEqual([])
    stop()
  })
})
