import { useCallback, useEffect, useRef, useState } from 'react'
import { ModelError } from '../../shared/index.ts'

/** How many models are asked at the same time. */
const AT_ONCE = 4

export type Result =
  | { status: 'testing' }
  /** `dimension` for an embedding model. */
  | { status: 'ok'; ms: number; dimension?: number }
  | { status: 'fail'; message: string }
  | { status: 'no-key' | 'timeout' }

export interface Item {
  id: string
  /** Ask the model once. */
  run(signal: AbortSignal): Promise<{ ms: number; dimension?: number }>
}

const failed = (error: unknown): Result => {
  const { message } = error as Error
  if (error instanceof ModelError && (error.code === 'timeout' || error.code === 'no-key')) return { status: error.code }
  const code = error instanceof ModelError ? error.status : undefined
  // most providers' clients say the code themselves
  return { status: 'fail', message: code === undefined || message.includes(String(code)) ? message : `${code} · ${message}` }
}

/** Try models out, a few at a time. A model not in the results has not been tried. */
export function useConnectivityTest() {
  const [results, setResults] = useState<Readonly<Record<string, Result>>>({})
  /** The running test of each model; one that is no longer here has nothing more to say. */
  const running = useRef(new Map<string, AbortController>())
  const queue = useRef<Item[]>([])

  const test = useCallback(async (item: Item): Promise<void> => {
    running.current.get(item.id)?.abort()
    const stop = new AbortController()
    running.current.set(item.id, stop)
    setResults((current) => ({ ...current, [item.id]: { status: 'testing' } }))
    const result = await item.run(stop.signal).then((ok): Result => ({ status: 'ok', ...ok }), failed)
    if (running.current.get(item.id) !== stop) return
    running.current.delete(item.id)
    setResults((current) => ({ ...current, [item.id]: result }))
  }, [])

  const stop = useCallback(() => {
    queue.current = []
    const stopped = [...running.current.values()]
    running.current.clear()
    stopped.forEach((controller) => controller.abort())
    setResults((current) => Object.fromEntries(Object.entries(current).filter(([, { status }]) => status !== 'testing')))
  }, [])

  const testAll = useCallback(
    (items: readonly Item[]) => {
      stop()
      setResults({})
      const waiting = (queue.current = [...items])
      const next = async (): Promise<void> => {
        for (let item = waiting.shift(); item && queue.current === waiting; item = waiting.shift()) await test(item)
      }
      for (let i = 0; i < AT_ONCE; i++) void next()
    },
    [stop, test],
  )

  useEffect(() => stop, [stop])
  return { results, test, testAll, stop }
}
