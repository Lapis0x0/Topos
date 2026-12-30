import typesetWorkerUrl from '../../ui/typesetting/typesetWorker.ts?worker&url'
import type { HostWorker } from '../../platform/types.ts'

/** The typesetter's code: the built worker's file name holds its hash. In development nothing says it changed, so nothing is used again. */
export const typesetVersion: string = import.meta.env.DEV ? `dev-${Date.now()}` : typesetWorkerUrl

/** The typesetting worker, answering calls. */
export function createTypesetWorker(): HostWorker {
  const worker = new Worker(typesetWorkerUrl, { type: 'module', name: 'whiteboard-typeset' })
  const pending = new Map<number, { resolve(value: unknown): void; reject(error: Error): void }>()
  let next = 1
  const failAll = (error: Error) => {
    for (const { reject } of pending.values()) reject(error)
    pending.clear()
  }
  worker.addEventListener('message', (event: MessageEvent<{ id: number; result?: unknown; error?: string }>) => {
    const { id, result, error } = event.data
    const call = pending.get(id)
    if (!call) return
    pending.delete(id)
    if (error === undefined) call.resolve(result)
    else call.reject(new Error(error))
  })
  worker.addEventListener('error', (event) => failAll(new Error(event.message || 'the typesetting worker failed')))
  return {
    call: <T>(method: string, payload?: unknown) =>
      new Promise<T>((resolve, reject) => {
        const id = next++
        pending.set(id, { resolve: resolve as (value: unknown) => void, reject })
        try {
          worker.postMessage({ id, method, payload })
        } catch (error) {
          pending.delete(id)
          reject(error instanceof Error ? error : new Error(String(error)))
        }
      }),
    terminate: () => {
      worker.terminate()
      // whoever asked is going too: an answer that will not come is no error
      pending.clear()
    },
  }
}
