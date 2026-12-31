import { describe, it, expect, vi } from 'vitest'
import { FileCliModelCatalogStore } from './model-catalog-store.ts'
import type { AgentFiles } from '../../core/cli-runtime/cli-host.ts'

const createMemoryFiles = (): AgentFiles => {
  const files = new Map<string, string>()
  return {
    read: vi.fn(async (name: string) => JSON.parse(files.get(name) ?? 'null') as unknown),
    write: vi.fn(async (name: string, value: unknown) => {
      files.set(name, JSON.stringify(value))
    }),
  }
}

describe('FileCliModelCatalogStore', () => {
  it('round-trips a Grok ACP model catalog', async () => {
    const store = new FileCliModelCatalogStore(createMemoryFiles())
    await store.write(
      new Map([
        [
          'grok',
          [
            {
              id: 'grok-4.6',
              label: 'Grok 4.6',
              reasoningEfforts: [],
              isDefault: true,
            },
          ],
        ],
      ]),
    )

    await expect(store.read()).resolves.toEqual(
      new Map([
        [
          'grok',
          [
            {
              id: 'grok-4.6',
              label: 'Grok 4.6',
              reasoningEfforts: [],
              isDefault: true,
            },
          ],
        ],
      ]),
    )
  })
})
