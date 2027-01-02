import { Worker } from 'node:worker_threads'
import { pathToFileURL } from 'node:url'
import type { LocalEmbeddingCatalogEntry } from '../../domain/catalog.ts'
import type { Embedder } from '../embedding.ts'
import { WORKER_SOURCE } from './worker.ts'

const BATCH_SIZE = 16
/** A loaded model takes memory: it goes after this long without work. */
const IDLE_MS = 5 * 60_000

export interface LocalSessionOptions {
  entry: LocalEmbeddingCatalogEntry
  /** The folder of the entry's files. */
  modelDir: string
  /** The Transformers.js module to import. */
  engine: string
  device: 'cpu' | 'gpu'
}

interface Request {
  text: string
  resolve(vector: Float32Array): void
  reject(error: unknown): void
}

/**
 * One local model in a worker thread: inference holds its thread for as long
 * as it takes, and ending the thread frees the memory for certain.
 */
export class LocalSession implements Embedder {
  private worker: Worker | null = null
  private queue: Request[] = []
  private busy: Request[] = []
  private idle: ReturnType<typeof setTimeout> | undefined
  private disposed = false

  constructor(private readonly options: LocalSessionOptions) {}

  embed(text: string, kind: 'query' | 'document', signal?: AbortSignal): Promise<Float32Array> {
    if (this.disposed) return Promise.reject(new Error('the local model was closed'))
    signal?.throwIfAborted()
    const prefix = this.options.entry.prefixes?.[kind] ?? ''
    return new Promise((resolve, reject) => {
      const request = { text: prefix + text, resolve, reject }
      this.queue.push(request)
      // a cancelled request that has not started is not run
      signal?.addEventListener('abort', () => {
        const at = this.queue.indexOf(request)
        if (at >= 0) this.queue.splice(at, 1)
        reject(signal.reason)
      })
      // once the callers of this turn have all asked
      queueMicrotask(() => this.flush())
    })
  }

  async release(): Promise<void> {
    clearTimeout(this.idle)
    const worker = this.worker
    this.worker = null
    this.fail(new Error('the local model was released'))
    await worker?.terminate()
  }

  async dispose(): Promise<void> {
    this.disposed = true
    await this.release()
  }

  private flush(): void {
    if (this.busy.length > 0 || this.queue.length === 0) return
    clearTimeout(this.idle)
    this.busy = this.queue.splice(0, BATCH_SIZE)
    this.start().postMessage(this.busy.map((request) => request.text))
  }

  private start(): Worker {
    if (this.worker) return this.worker
    const { entry, modelDir, engine, device } = this.options
    const worker = new Worker(WORKER_SOURCE, {
      eval: true,
      workerData: {
        engine: pathToFileURL(engine).href,
        modelDir,
        dtype: entry.dtype ?? 'q8',
        device: device === 'gpu' && entry.devices.includes('gpu') ? 'webgpu' : 'cpu',
        pooling: entry.pooling,
        normalize: entry.normalize,
        maxTokens: entry.maxTokens,
      },
    })
    worker.on('message', (message: { vectors: Float32Array[] } | { error: string }) => {
      const batch = this.busy
      this.busy = []
      if ('error' in message) {
        // a worker that failed is not to be trusted: the next batch gets a new one
        this.worker = null
        void worker.terminate()
        for (const request of batch) request.reject(new Error(message.error))
      } else batch.forEach((request, index) => request.resolve(message.vectors[index]!))
      if (this.queue.length > 0) this.flush()
      else this.idle = setTimeout(() => void this.release(), IDLE_MS)
    })
    const crash = (error: Error) => {
      if (this.worker !== worker) return
      this.worker = null
      this.fail(error)
    }
    worker.on('error', crash)
    worker.on('exit', (code) => crash(new Error(`the local model's worker stopped (${code})`)))
    return (this.worker = worker)
  }

  private fail(error: Error): void {
    for (const request of [...this.busy, ...this.queue]) request.reject(error)
    this.busy = []
    this.queue = []
  }
}
