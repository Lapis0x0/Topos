import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { mkdir, rename, rm, stat } from 'node:fs/promises'
import { dirname } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { ReadableStream } from 'node:stream/web'

export interface DownloadFileOptions {
  url: string
  /** `ctx.net.fetch`: by way of the person's proxy. */
  fetch: typeof fetch
  /** Absolute path of the finished, verified file. */
  destPath: string
  /** Absolute path of the file while it downloads; what is there is resumed. */
  partialPath: string
  /** When known: a different size fails the download. */
  expectedByteSize?: number
  /** Lower-case hex of the whole file. */
  checksum: { algorithm: 'sha256' | 'sha512'; hex: string }
  signal?: AbortSignal
  /** Bytes received so far, a resumed prefix included. */
  onProgress?: (receivedBytes: number) => void
}

export class DownloadVerificationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'DownloadVerificationError'
  }
}

/**
 * Stream one file to disk, resuming what an earlier try left, and move it into
 * place only when its size and hash are the expected ones. Nothing is held in
 * memory: weights run to a gigabyte.
 */
export async function downloadFileResumable(options: DownloadFileOptions): Promise<void> {
  const { url, destPath, partialPath, expectedByteSize, checksum, signal } = options
  signal?.throwIfAborted()
  await mkdir(dirname(destPath), { recursive: true })
  let startOffset = await stat(partialPath).then(
    (info) => info.size,
    () => 0,
  )
  // a partial at or past the expected size is stale
  if (expectedByteSize !== undefined && startOffset >= expectedByteSize) startOffset = 0

  const request = (offset: number) => options.fetch(url, { headers: offset > 0 ? { Range: `bytes=${offset}-` } : {}, signal })
  let response = await request(startOffset)
  // the partial holds at least as much as there is to get: nothing to resume
  if (response.status === 416 && startOffset > 0) {
    await response.body?.cancel()
    await rm(partialPath, { force: true })
    startOffset = 0
    response = await request(0)
  }
  if (!response.ok) throw new Error(`Download failed: HTTP ${response.status} ${response.statusText}`)
  if (!response.body) throw new Error('Download response had no body')
  const resumed = startOffset > 0 && response.status === 206

  const hash = createHash(checksum.algorithm)
  let received = resumed ? startOffset : 0
  if (resumed) for await (const chunk of createReadStream(partialPath)) hash.update(chunk as Buffer)

  const count = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      hash.update(chunk)
      received += chunk.byteLength
      options.onProgress?.(received)
      controller.enqueue(chunk)
    },
  })
  await pipeline(
    Readable.fromWeb(response.body.pipeThrough(count) as unknown as ReadableStream),
    createWriteStream(partialPath, { flags: resumed ? 'a' : 'w' }),
    { signal },
  )

  // what fails the check is removed: resuming it would fail the same way every time
  const reject = async (message: string) => {
    await rm(partialPath, { force: true })
    throw new DownloadVerificationError(message)
  }
  if (expectedByteSize !== undefined && received !== expectedByteSize) {
    await reject(`Downloaded ${received} bytes, expected ${expectedByteSize}`)
  }
  const digest = hash.digest('hex')
  if (digest !== checksum.hex) await reject(`${checksum.algorithm} mismatch: expected ${checksum.hex}, got ${digest}`)
  await rename(partialPath, destPath)
}
