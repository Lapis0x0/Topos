// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { Context, Service } from '@topos/cordis'
import { Actions, Addresses, Config, Dialogs, I18n, Notifications, Vault, Views, Workspace } from '@topos/core/client'
import { MemoryFileSystem, loadAndUnload } from '@topos/core/testing'
import { MarkdownService } from '@topos/markdown/client'
import { agentClient } from './index.ts'

class StubRemote extends Service {
  constructor(ctx: Context) {
    super(ctx, 'remote')
  }

  service() {
    return {}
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
    ctx.use(Config)
    ctx.use(Workspace, { clientKind: 'test' })
    ctx.use(Dialogs)
    ctx.use(Notifications)
    ctx.use(Actions)
    ctx.use(MarkdownService)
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
  })
})
