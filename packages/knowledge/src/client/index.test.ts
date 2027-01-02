// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { Context, Service } from '@topos/cordis'
import {
  Actions,
  Addresses,
  Config,
  Dialogs,
  I18n,
  Notifications,
  PluginManager,
  Previews,
  Settings,
  Vault,
  Views,
  Workspace,
} from '@topos/core/client'
import { MemoryFileSystem, loadAndUnload } from '@topos/core/testing'
import { knowledgeClient } from './index.ts'

class StubRemote extends Service {
  constructor(ctx: Context) {
    super(ctx, 'remote')
  }

  service() {
    return { state: async () => null }
  }

  subscribe() {
    return () => {}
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
    ctx.use(Settings)
    ctx.use(Actions)
    ctx.use(Dialogs)
    ctx.use(Notifications)
    ctx.use(Previews)
    ctx.use(Workspace, { clientKind: 'web' })
    ctx.use(PluginManager, { catalog: [] })
  })
  await expect.poll(() => root.get('workspace', false) && root.get('plugins', false)).toBeTruthy()
  return root
}

describe('knowledgeClient', () => {
  it('unloads without leaving anything', async () => {
    const root = await app()
    const { before, loaded, after } = await loadAndUnload(root, knowledgeClient as never)
    expect(loaded).not.toEqual(before)
    expect(after).toEqual(before)
    await root.fiber.dispose()
  })
})
