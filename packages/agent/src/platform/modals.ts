import type { ReactNode } from 'react'

export interface OpenModal {
  id: number
  title?: string
  className?: string
  render(close: () => void): ReactNode
  /** The modal is gone, however it was closed. */
  onClose?(): void
}

/** The dialogs open over one chat view, the last on top. */
export class Modals {
  private open: readonly OpenModal[] = []
  private nextId = 1
  private readonly listeners = new Set<() => void>()

  getSnapshot = (): readonly OpenModal[] => this.open

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  show(modal: Omit<OpenModal, 'id'>): void {
    this.set([...this.open, { ...modal, id: this.nextId++ }])
  }

  close(id: number): void {
    const closed = this.open.find((modal) => modal.id === id)
    if (!closed) return
    this.set(this.open.filter((modal) => modal !== closed))
    closed.onClose?.()
  }

  private set(open: readonly OpenModal[]): void {
    this.open = open
    for (const listener of this.listeners) listener()
  }
}
