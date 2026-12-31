import { afterEach, describe, expect, it, vi } from 'vitest'
import { Context, Service } from '@topos/cordis'
import type {} from '@topos/core/host'
import { MemoryFileSystem } from '@topos/core/testing'
import type { RecordedEdit } from '../core/cli-runtime/cli-host.ts'
import type { CliRuntime, CliRuntimeEvent } from '../core/cli-runtime/types.ts'
import { ToolCallResponseStatus } from '../types/tool-call.types.ts'
import { UnreportedEdits } from './unreported-edits.ts'

const TEXTS: Record<string, string> = { 'a.md': 'one', 'b.yoloboard': '{}' }

class StubIndex extends Service {
  constructor(ctx: Context) {
    super(ctx, 'metadata')
  }
  indexedText(path: string) {
    return TEXTS[path] ?? null
  }
}

async function setup() {
  const root = new Context()
  await root.use((ctx: Context) => {
    ctx.use(MemoryFileSystem, TEXTS)
    ctx.use(StubIndex)
  })
  const found: RecordedEdit[] = []
  let send: (event: CliRuntimeEvent) => void = () => undefined
  await root.use(
    Object.assign(
      (ctx: Context) => {
        const edits = new UnreportedEdits(ctx, async (edit) => void found.push(edit))
        edits.follow({ subscribe: (listener: typeof send) => ((send = listener), () => undefined) } as unknown as CliRuntime)
      },
      { inject: ['fs', 'metadata'] },
    ),
  )
  const tool = (status: ToolCallResponseStatus) =>
    send({
      type: 'message_upsert',
      message: { role: 'tool', id: 'm', toolCalls: [{ request: { id: 'run', name: 'exec' }, response: { status } }] },
    } as CliRuntimeEvent)
  return { fs: root.fs as MemoryFileSystem, found, tool }
}

const settle = () => new Promise((done) => setImmediate(done))

afterEach(() => vi.useRealTimers())

describe('changes no CLI reports', () => {
  it('are taken for the agent while its tool runs, and a moment longer', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const { fs, found, tool } = await setup()
    fs.externalWrite('a.md', 'mine')
    tool(ToolCallResponseStatus.Running)
    fs.externalWrite('a.md', 'two')
    await settle()
    tool(ToolCallResponseStatus.Success)
    vi.advanceTimersByTime(500)
    fs.externalWrite('a.md', 'three')
    await settle()
    vi.advanceTimersByTime(5000)
    fs.externalWrite('a.md', 'mine again')
    await settle()
    expect(found).toEqual([
      { path: 'a.md', beforeContent: 'one', afterContent: 'two' },
      { path: 'a.md', beforeContent: 'one', afterContent: 'three' },
    ])
  })

  it('leave out what is written in Topos, new notes and other files', async () => {
    const { fs, found, tool } = await setup()
    tool(ToolCallResponseStatus.Running)
    await fs.write('a.md', new TextEncoder().encode('typed'))
    fs.externalWrite('new.md', 'hello')
    fs.externalWrite('b.yoloboard', '{ }')
    await settle()
    expect(found).toEqual([])
  })
})
