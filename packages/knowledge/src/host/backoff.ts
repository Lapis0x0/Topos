export interface BackoffOptions {
  attempts?: number
  /** Before the first retry, then doubled. */
  delayMs?: number
  maxDelayMs?: number
  /** Whether the error is worth another try. */
  retry(error: unknown): boolean
  signal?: AbortSignal
}

const wait = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    signal?.throwIfAborted()
    const onAbort = () => {
      clearTimeout(timer)
      reject(signal!.reason)
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    signal?.addEventListener('abort', onAbort, { once: true })
  })

export async function backoff<T>(run: () => Promise<T>, options: BackoffOptions): Promise<T> {
  const { attempts = 6, delayMs = 1500, maxDelayMs = 30_000, retry, signal } = options
  for (let attempt = 1; ; attempt++) {
    signal?.throwIfAborted()
    try {
      return await run()
    } catch (error) {
      if (attempt >= attempts || signal?.aborted || !retry(error)) throw error
      await wait(Math.min(maxDelayMs, delayMs * 2 ** (attempt - 1)), signal)
    }
  }
}
