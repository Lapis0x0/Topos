import { z } from 'zod'
import { CLI_RUNTIME_IDS, type CliRuntimeId, type CliRuntimeModel } from '../../core/cli-runtime/types.ts'
import type { AgentFiles } from '../../core/cli-runtime/cli-host.ts'
import type { CliModelCatalogStore } from './model-catalog.ts'

const FILE_NAME = 'cli-models.json'

const modelSchema = z.object({
  id: z.string(),
  label: z.string(),
  description: z.string().optional(),
  reasoningEfforts: z.array(z.object({ id: z.string(), description: z.string().optional() })),
  defaultReasoningEffort: z.string().optional(),
  isDefault: z.boolean().optional(),
})

const documentSchema = z.object({
  schemaVersion: z.literal(1),
  providers: z.partialRecord(z.enum(CLI_RUNTIME_IDS), z.array(modelSchema)),
})

/** The models each CLI reported last, so the picker is filled before the CLI has started. */
export class FileCliModelCatalogStore implements CliModelCatalogStore {
  private writeTail: Promise<unknown> = Promise.resolve()

  constructor(private readonly files: AgentFiles) {}

  async read(): Promise<Map<CliRuntimeId, readonly CliRuntimeModel[]>> {
    const value = await this.files.read(FILE_NAME)
    if (value === null) return new Map()
    const { providers } = documentSchema.parse(value)
    return new Map(CLI_RUNTIME_IDS.flatMap((id) => (providers[id] ? [[id, providers[id]] as const] : [])))
  }

  write(models: ReadonlyMap<CliRuntimeId, readonly CliRuntimeModel[]>): Promise<void> {
    const task = this.writeTail.then(() =>
      this.files.write(FILE_NAME, documentSchema.parse({ schemaVersion: 1, providers: Object.fromEntries(models) })),
    )
    this.writeTail = task.catch(() => undefined)
    return task
  }
}
