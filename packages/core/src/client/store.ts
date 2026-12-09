/**
 * A minimal observable for UI-facing state: `getSnapshot` returns a value
 * whose identity changes on every update, so React's
 * `useSyncExternalStore` can read it directly.
 */
export class Observable<T> {
  private listeners = new Set<() => void>()

  constructor(private value: T) {}

  getSnapshot = (): T => this.value

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  set(value: T): void {
    if (Object.is(value, this.value)) return
    this.value = value
    for (const listener of [...this.listeners]) listener()
  }
}
