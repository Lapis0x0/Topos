import { describe, expect, it, vi } from 'vitest'
import { Context, Service } from '@topos/cordis'
import {
  Actions,
  Addresses,
  Dialogs,
  FileUndo,
  I18n,
  Notifications,
  PendingEditsClient,
  Vault,
  VaultOps,
  Views,
  Workspace,
} from '@topos/core/client'
import { MemoryFileSystem, loadAndUnload } from '@topos/core/testing'
import { MarkdownFiles, MarkdownService } from '@topos/markdown/client'
import { whiteboardClient } from './index.ts'

class StubRemote extends Service {
  constructor(ctx: Context) {
    super(ctx, 'remote')
  }

  service() {
    return { all: async () => ({}) }
  }

  subscribe() {
    return () => undefined
  }
}

class StubVaultOps extends VaultOps {
  async rename() {
    return { updated: [] }
  }
}

async function app(files: Record<string, string> = {}) {
  const root = new Context()
  await root.use((ctx: Context) => {
    ctx.use(MemoryFileSystem, files)
    ctx.use(I18n, { locale: 'en' })
    ctx.use(StubRemote)
    ctx.use(Views)
    ctx.use(Addresses)
    ctx.use(Vault)
    ctx.use(Workspace, { clientKind: 'test' })
    ctx.use(Dialogs)
    ctx.use(Notifications)
    ctx.use(FileUndo)
    ctx.use(Actions)
    ctx.use(StubVaultOps)
    ctx.use(MarkdownService)
    ctx.use(MarkdownFiles)
    ctx.use(PendingEditsClient)
  })
  for (let i = 0; i < 5; i++) await new Promise((done) => setTimeout(done, 0))
  return root
}

describe('the whiteboard plugin', () => {
  it('leaves no trace when unloaded', async () => {
    const root = await app()
    const { before, loaded, after } = await loadAndUnload(root, whiteboardClient)
    expect(loaded['service:views']).toContain('whiteboard.page')
    expect(loaded['service:actions']).toContain('whiteboard.new')
    expect(after).toEqual(before)
  })

  it('makes a board beside the current page and opens it', async () => {
    const root = await app({ 'notes/a.md': '' })
    await root.use(whiteboardClient)
    root.workspace.open('notes/a.md')
    await root.actions.run('whiteboard.new', { targets: [] })
    await vi.waitFor(() => expect(root.workspace.current()?.address).toMatch(/^notes\/.+\.yoloboard$/))
    expect(root.vault.files()).toContain(root.workspace.current()!.address)
  })
})
