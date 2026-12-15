import { Service, type Context } from '@topos/cordis'
import { Observable } from './store.ts'

declare module '@topos/cordis' {
  interface Context {
    notifications: Notifications
  }
}

/** What a notice offers to do: an action, run on `targets` when clicked. */
export interface NoticeAction {
  id: string
  targets?: readonly string[]
  /** The button's text. Default: the action's title. */
  label?: string
}

export interface NoticeOptions {
  message: string
  tone?: 'neutral' | 'danger'
  action?: NoticeAction
  /** How long it stays, in milliseconds; 0 keeps it until dismissed. Default 6000, or 0 with an action. */
  timeout?: number
}

export interface Notice extends NoticeOptions {
  id: string
}

/**
 * Notices (`ctx.notifications`): short messages in the corner of the window,
 * such as "sync finished" or "this file changed on disk", each with at most
 * one action. They hold text, never components; anything more is a page
 * (`ctx.workspace.openModal`). A notice goes when it times out, is dismissed,
 * or the plugin that showed it unloads.
 */
export class Notifications extends Service {
  readonly list = new Observable<readonly Notice[]>([])
  private nextId = 1

  constructor(ctx: Context) {
    super(ctx, 'notifications')
  }

  /** Show a notice. Returns a function that dismisses it. */
  show(options: NoticeOptions): () => void {
    const notice: Notice = { ...options, id: `notice-${this.nextId++}` }
    const timeout = options.timeout ?? (options.action ? 0 : 6000)
    return this.ctx.effect(() => {
      this.list.set([...this.list.getSnapshot(), notice])
      const timer = timeout > 0 ? setTimeout(() => this.dismiss(notice.id), timeout) : undefined
      return () => {
        clearTimeout(timer)
        this.dismiss(notice.id)
      }
    }, 'notifications.show') as () => void
  }

  dismiss(id: string): void {
    const list = this.list.getSnapshot()
    if (list.some((notice) => notice.id === id)) this.list.set(list.filter((notice) => notice.id !== id))
  }
}
