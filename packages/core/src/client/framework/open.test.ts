import { describe, expect, it } from 'vitest'
import { Context } from '@topos/cordis'
import { MemoryFileSystem } from '../../testing/memory-fs.ts'
import { Workspace } from '../workspace.ts'
import { Addresses } from './addresses.ts'
import { openAddress } from './open.ts'

describe('openAddress', () => {
  it('opens folders and topos: pages in the stage, not only files', async () => {
    const root = new Context()
    await root.use(MemoryFileSystem, { 'dir/a.md': 'a' })
    await root.use(Addresses)
    await root.use(Workspace, { clientKind: 'test' })
    await openAddress(root, 'topos:search?q=复习')
    expect(root.workspace.current()?.address).toBe('topos:search?q=复习')
    await openAddress(root, 'dir/')
    expect(root.workspace.current()?.address).toBe('dir/')
    await openAddress(root, 'dir/a.md')
    expect(root.workspace.current()?.address).toBe('dir/a.md')
  })
})
