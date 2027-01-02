import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { LOCAL_EMBEDDING_CATALOG, type LocalEmbeddingCatalogEntry } from '../../domain/catalog.ts'
import type { LocalModelState } from '../../shared/local.ts'
import { downloadFileResumable } from './download.ts'
import { installRuntime, isRuntimeInstalled, RUNTIME_DOWNLOAD_BYTES } from './runtime.ts'

const NOT_INSTALLED: LocalModelState = { status: 'not-installed' }

export interface LocalModelsOptions {
  /** The machine's data folder: weights do not belong in a vault. */
  dataDir: string
  endpoint(): string
  fetch: typeof fetch
  onChange(): void
  catalog?: readonly LocalEmbeddingCatalogEntry[]
}

interface Job {
  promise: Promise<void>
  abort: AbortController
}

/**
 * The local models on this machine: downloading (resumed and hash-checked,
 * one at a time, with the engine first) and removing.
 */
export class LocalModels {
  private readonly states = new Map<string, LocalModelState>()
  private readonly jobs = new Map<string, Job>()
  private readonly removals = new Map<string, Promise<void>>()
  private chain: Promise<void> = Promise.resolve()
  private readonly catalog: readonly LocalEmbeddingCatalogEntry[]

  constructor(private readonly options: LocalModelsOptions) {
    this.catalog = options.catalog ?? LOCAL_EMBEDDING_CATALOG
  }

  entry(id: string): LocalEmbeddingCatalogEntry {
    const entry = this.catalog.find((candidate) => candidate.id === id)
    if (!entry) throw new Error(`There is no local model "${id}".`)
    return entry
  }

  state(id: string): LocalModelState {
    return this.states.get(id) ?? NOT_INSTALLED
  }

  snapshot(): Record<string, LocalModelState> {
    return Object.fromEntries(this.catalog.map(({ id }) => [id, this.state(id)]))
  }

  /** The folder Transformers.js finds a model in, by its name there. */
  get root(): string {
    return join(this.options.dataDir, 'embedding', 'models')
  }

  dir(entry: LocalEmbeddingCatalogEntry): string {
    return join(this.root, entry.id, entry.revision)
  }

  /** Read which models are on disk; no network. */
  async scan(): Promise<void> {
    const engine = await isRuntimeInstalled(this.options.dataDir)
    for (const entry of this.catalog) {
      if (this.jobs.has(entry.id) || this.removals.has(entry.id)) continue
      if (engine && (await this.complete(entry))) this.set(entry.id, { status: 'ready' })
    }
  }

  private async complete(entry: LocalEmbeddingCatalogEntry): Promise<boolean> {
    try {
      await readFile(join(this.dir(entry), 'manifest.json'))
      for (const file of entry.files) {
        if ((await stat(join(this.dir(entry), file.path))).size !== file.byteSize) return false
      }
      return true
    } catch {
      return false
    }
  }

  /** Asking again while it runs or waits gives the same job. */
  download(id: string): Promise<void> {
    const running = this.jobs.get(id)
    if (running) return running.promise
    const entry = this.entry(id)
    const abort = new AbortController()
    this.set(id, { status: 'downloading', receivedBytes: 0, totalBytes: entry.totalBytes, part: 'model' })
    // forgotten before the promise settles, so that asking again afterwards starts anew
    const forget = () => {
      if (this.jobs.get(id)?.abort === abort) this.jobs.delete(id)
    }
    const promise = this.chain.then(() => this.fetch(entry, abort.signal)).finally(forget)
    this.chain = promise.catch(() => {})
    this.jobs.set(id, { promise, abort })
    return promise
  }

  private async fetch(entry: LocalEmbeddingCatalogEntry, signal: AbortSignal): Promise<void> {
    try {
      await this.removals.get(entry.id)
      signal.throwIfAborted()
      const { dataDir } = this.options
      const endpoint = this.options.endpoint()
      if (!(await isRuntimeInstalled(dataDir))) {
        await installRuntime(dataDir, {
          endpoint,
          fetch: this.options.fetch,
          signal,
          onProgress: (receivedBytes) =>
            this.set(entry.id, { status: 'downloading', receivedBytes, totalBytes: RUNTIME_DOWNLOAD_BYTES, part: 'engine' }),
        })
      }
      await mkdir(this.dir(entry), { recursive: true })
      let before = 0
      for (const file of entry.files) {
        const destPath = join(this.dir(entry), file.path)
        const done = await stat(destPath).then(
          (info) => info.size === file.byteSize,
          () => false,
        )
        if (!done) {
          await downloadFileResumable({
            fetch: this.options.fetch,
            url: `${endpoint}/${entry.hfRepo}/resolve/${entry.revision}/${file.path}`,
            destPath,
            partialPath: `${destPath}.partial`,
            expectedByteSize: file.byteSize,
            checksum: { algorithm: 'sha256', hex: file.sha256 },
            signal,
            onProgress: (bytes) =>
              this.set(entry.id, { status: 'downloading', receivedBytes: before + bytes, totalBytes: entry.totalBytes, part: 'model' }),
          })
        }
        before += file.byteSize
      }
      await writeFile(join(this.dir(entry), 'manifest.json'), JSON.stringify({ id: entry.id, revision: entry.revision }) + '\n')
      this.set(entry.id, { status: 'ready' })
    } catch (error) {
      this.set(
        entry.id,
        signal.aborted ? NOT_INSTALLED : { status: 'failed', error: error instanceof Error ? error.message : String(error) },
      )
      throw error
    }
  }

  cancel(id: string): void {
    const job = this.jobs.get(id)
    if (!job) return
    job.abort.abort()
    this.set(id, NOT_INSTALLED)
  }

  async remove(id: string): Promise<void> {
    const entry = this.entry(id)
    const job = this.jobs.get(id)
    job?.abort.abort()
    this.jobs.delete(id)
    const removal = (async () => {
      await job?.promise.catch(() => {})
      await rm(join(this.root, entry.id), { recursive: true, force: true })
      this.set(id, NOT_INSTALLED)
    })()
    this.removals.set(id, removal)
    try {
      await removal
    } finally {
      this.removals.delete(id)
    }
  }

  async dispose(): Promise<void> {
    for (const job of this.jobs.values()) job.abort.abort()
    await this.chain
  }

  private set(id: string, state: LocalModelState): void {
    this.states.set(id, state)
    this.options.onChange()
  }
}
