import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { createModels, fauxProvider, type FauxModelDefinition } from '@earendil-works/pi-ai'
import { Context } from '@topos/cordis'
import { NodeFileSystem } from '@topos/core/host'
import { type AssistantSettings, DEFAULT_ASSISTANT_SETTINGS } from '../../../core/assistants/types.ts'
import type { RecordedEdit } from '../../../core/cli-runtime/cli-host.ts'
import { agentFiles } from '../../agent-files.ts'
import { NO_TOOLS } from '../../tools/testing.ts'
import { CliConversationController } from '../conversation-controller.ts'
import { ToposRuntime } from './ToposRuntime.ts'
import type { ToposTool } from './tool.ts'

/** A vault on the disk, a model that says what it is told to, and conversations with the agent in it. */
export async function openTestVault({
  files = {},
  models: definitions = [{ id: 'small', reasoning: true }, { id: 'large' }] as FauxModelDefinition[],
  settings = {},
  tools = [],
}: { files?: Record<string, string>; models?: FauxModelDefinition[]; settings?: Partial<AssistantSettings>; tools?: ToposTool[] } = {}) {
  const vault = await mkdtemp(join(tmpdir(), 'topos-agent-'))
  const write = async (path: string, text: string) => {
    await mkdir(dirname(join(vault, path)), { recursive: true })
    await writeFile(join(vault, path), text)
  }
  for (const [path, text] of Object.entries(files)) await write(path, text)
  const ctx = new Context()
  const fiber = ctx.use(NodeFileSystem, { root: vault })
  await fiber
  const model = fauxProvider({ provider: 'faux', models: definitions })
  const pi = createModels()
  pi.setProvider(model.provider)
  const edits: RecordedEdit[] = []
  const host = {
    vaultPath: vault,
    files: agentFiles(ctx.fs, '.topos/agent'),
    getCliPath: () => undefined,
    recordEdit: async (edit: RecordedEdit) => void edits.push(edit),
    tools: NO_TOOLS,
  }
  const services = {
    fs: ctx.fs,
    models: {
      pi,
      settled: async () => {},
      resolve: () => ({ provider: 'faux', model: 'small' }),
      chosen: async () => definitions.map(({ id }) => ({ provider: 'faux', model: id })),
    },
    settings: async () => ({ ...DEFAULT_ASSISTANT_SETTINGS, ...settings }),
    tools: async () => tools,
    mcp: { status: async () => [], toggle: async () => {}, reconnect: async () => {} },
  }
  /** As the chat holds one: through the controller all runtimes share. */
  const converse = (assistantId?: string) => {
    const runtime = new ToposRuntime(host, services, assistantId)
    const controller = new CliConversationController(runtime)
    const say = (text: string, id: string = crypto.randomUUID()) =>
      controller.sendTurn({ userMessage: { role: 'user', id, content: null, promptContent: text, mentionables: [] }, content: text })
    const settled = () =>
      new Promise<void>((done) => {
        const check = () => !['running'].includes(controller.getSnapshot().runState) && (stop(), done())
        const stop = controller.subscribe(check)
        check()
      })
    return { runtime, controller, say, settled }
  }
  return {
    vault,
    model,
    edits,
    write,
    converse,
    read: (path: string) => readFile(join(vault, path), 'utf8'),
    async close() {
      await fiber.dispose()
      await rm(vault, { recursive: true, force: true })
    },
  }
}
