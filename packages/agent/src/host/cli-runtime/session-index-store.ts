import type { AgentFiles } from '../../core/cli-runtime/cli-host.ts'
import {
  CLI_SESSION_INDEX_SCHEMA_VERSION,
  type CliSessionIndexDocument,
  type CliSessionIndexEntry,
  type CliSessionIndexMutator,
  type CliSessionIndexStore,
  cliSessionIndexDocumentSchema,
  cliSessionIndexEntrySchema,
  getCliSessionIndexKey,
} from './session-index.ts'
import type { CliSessionRef } from '../../core/cli-runtime/types.ts'

const FILE_NAME = 'cli-sessions.json'

/** What Topos remembers about each CLI session besides what the CLI keeps itself. */
export class FileCliSessionIndexStore implements CliSessionIndexStore {
  private document: Promise<CliSessionIndexDocument> | null = null
  private writeQueue: Promise<unknown> = Promise.resolve()

  constructor(private readonly files: AgentFiles) {}

  async list(): Promise<CliSessionIndexEntry[]> {
    return Object.values((await this.read()).sessions)
  }

  async get(ref: CliSessionRef): Promise<CliSessionIndexEntry | null> {
    return (await this.read()).sessions[getCliSessionIndexKey(ref)] ?? null
  }

  async upsert(entry: CliSessionIndexEntry): Promise<void> {
    await this.change((sessions) => {
      sessions[getCliSessionIndexKey(entry)] = entry
    })
  }

  update(ref: CliSessionRef, mutator: CliSessionIndexMutator): Promise<CliSessionIndexEntry> {
    return this.change((sessions) => {
      const key = getCliSessionIndexKey(ref)
      const next = cliSessionIndexEntrySchema.parse(mutator(sessions[key] ?? null))
      if (getCliSessionIndexKey(next) !== key) {
        throw new Error('Session index update cannot change native identity.')
      }
      sessions[key] = next
      return next
    })
  }

  remove(ref: CliSessionRef): Promise<boolean> {
    return this.change(
      (sessions) => Reflect.has(sessions, getCliSessionIndexKey(ref)) && Reflect.deleteProperty(sessions, getCliSessionIndexKey(ref)),
    )
  }

  private read(): Promise<CliSessionIndexDocument> {
    this.document ??= this.files
      .read(FILE_NAME)
      .then((value) =>
        value === null ? { schemaVersion: CLI_SESSION_INDEX_SCHEMA_VERSION, sessions: {} } : cliSessionIndexDocumentSchema.parse(value),
      )
    return this.document
  }

  private change<T>(edit: (sessions: CliSessionIndexDocument['sessions']) => T): Promise<T> {
    const next = this.writeQueue.then(async () => {
      const document = await this.read()
      const result = edit(document.sessions)
      await this.files.write(FILE_NAME, document)
      return result
    })
    this.writeQueue = next.catch(() => undefined)
    return next
  }
}
