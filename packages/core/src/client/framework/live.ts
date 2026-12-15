/** A value that changes over time, in the shape React's `useSyncExternalStore` reads. */
export interface LiveSource<T> {
  getSnapshot(): T
  subscribe(listener: () => void): () => void
}

interface Entry<T> {
  value: T
  listeners: Set<() => void>
  stop?: () => void
  source: LiveSource<T>
}

/**
 * Values computed per key, kept up to date only while someone watches them.
 * The first subscriber to a key starts its producer; the last one leaving
 * stops it and forgets the key. `restart` re-runs every live producer, for
 * when what they depend on (the registered providers) changed.
 */
export class LiveCache<T> {
  private entries = new Map<string, Entry<T>>()

  constructor(
    private initial: (key: string) => T,
    private produce: (key: string, set: (value: T) => void) => () => void,
  ) {}

  /** The source for `key`; the same object for as long as the key is watched. */
  source(key: string): LiveSource<T> {
    const existing = this.entries.get(key)
    if (existing) return existing.source
    const entry: Entry<T> = {
      value: this.initial(key),
      listeners: new Set(),
      source: {
        getSnapshot: () => entry.value,
        subscribe: (listener) => {
          entry.listeners.add(listener)
          if (entry.listeners.size === 1) {
            // A source kept by its caller after everyone left (React re-subscribes after effects re-run) rejoins the cache.
            if (!this.entries.has(key)) this.entries.set(key, entry)
            this.start(key, entry)
          }
          return () => {
            if (!entry.listeners.delete(listener) || entry.listeners.size) return
            entry.stop?.()
            entry.stop = undefined
            if (this.entries.get(key) === entry) this.entries.delete(key)
          }
        },
      },
    }
    this.entries.set(key, entry)
    return entry.source
  }

  /** Stop and start every watched key again. */
  restart(): void {
    for (const [key, entry] of this.entries) {
      if (!entry.listeners.size) continue
      entry.stop?.()
      this.start(key, entry)
    }
  }

  /** How many keys are being watched, for tests. */
  get size(): number {
    return [...this.entries.values()].filter((entry) => entry.listeners.size).length
  }

  private start(key: string, entry: Entry<T>): void {
    let live = true
    const stop = this.produce(key, (value) => {
      if (!live || Object.is(value, entry.value)) return
      entry.value = value
      for (const listener of [...entry.listeners]) listener()
    })
    entry.stop = () => {
      live = false
      stop()
    }
  }
}
