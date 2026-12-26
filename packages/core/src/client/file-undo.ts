import { Service, type Context } from '@topos/cordis'

declare module '@topos/cordis' {
  interface Context {
    fileUndo: FileUndo
  }
}

/** How long a notice offers to undo, in milliseconds. The action stays available after it. */
const OFFERED = 10_000

/**
 * Taking back the last change to files as a whole (`ctx.fileUndo`): a
 * deletion, a move or a rename. Edits inside a file have the editor's own undo.
 */
export class FileUndo extends Service {
  static inject = ['notifications', 'i18n']

  private last?: () => Promise<void>
  private dismiss?: () => void

  constructor(ctx: Context) {
    super(ctx, 'fileUndo')
  }

  /** Whether there is something to take back. */
  get available(): boolean {
    return this.last !== undefined
  }

  /** Say what was done, with a button that takes it back. */
  done(message: string, undo: () => Promise<void>): void {
    this.dismiss?.()
    this.last = undo
    this.dismiss = this.ctx.notifications.show({
      message,
      action: { id: 'file.undo', label: this.ctx.i18n.t('core.file.undo') },
      timeout: OFFERED,
    })
  }

  /** Take the last change back. Says so when it cannot be, for example because the place is taken again. */
  async undo(): Promise<void> {
    const undo = this.last
    if (!undo) return
    this.last = undefined
    this.dismiss?.()
    this.dismiss = undefined
    try {
      await undo()
    } catch (error) {
      this.ctx.logger('files').warn(error)
      this.ctx.notifications.show({ message: this.ctx.i18n.t('core.file.undoFailed'), tone: 'danger' })
    }
  }
}
