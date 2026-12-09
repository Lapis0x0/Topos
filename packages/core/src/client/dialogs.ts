import { Service, type Context } from '@topos/cordis'
import { Observable } from './store.ts'

declare module '@topos/cordis' {
  interface Context {
    dialogs: Dialogs
  }
}

export interface PromptOptions {
  title: string
  value?: string
  /** Select only this part of `value` at first (for a file name, the part before the extension). */
  selection?: [number, number]
  confirmLabel?: string
}

export interface ConfirmOptions {
  title: string
  message?: string
  confirmLabel?: string
  danger?: boolean
}

export interface MenuItem {
  label: string
  run(): void | Promise<void>
  danger?: boolean
}

export interface PickerItem {
  id: string
  label: string
  detail?: string
  hint?: string
}

export interface PickerOptions {
  placeholder: string
  /** The items for the current query, best first. */
  items(query: string): PickerItem[]
  choose(item: PickerItem): void
}

/** The dialog currently shown, if any. Only one is open at a time. */
export type OpenDialog =
  | { kind: 'prompt'; options: PromptOptions; done(value: string | null): void }
  | { kind: 'confirm'; options: ConfirmOptions; done(value: boolean): void }
  | { kind: 'menu'; x: number; y: number; items: MenuItem[]; done(): void }
  | { kind: 'picker'; options: PickerOptions; done(): void }
  | { kind: 'custom'; title: string; render: () => unknown; done(): void }

/**
 * Dialogs (`ctx.dialogs`): prompts, confirmations, context menus and the
 * picker behind the command palette and the quick switcher. Opening one
 * closes the one before it.
 */
export class Dialogs extends Service {
  readonly current = new Observable<OpenDialog | null>(null)

  constructor(ctx: Context) {
    super(ctx, 'dialogs')
  }

  prompt(options: PromptOptions): Promise<string | null> {
    return new Promise((resolve) => this.open({ kind: 'prompt', options, done: resolve }, () => resolve(null)))
  }

  confirm(options: ConfirmOptions): Promise<boolean> {
    return new Promise((resolve) => this.open({ kind: 'confirm', options, done: resolve }, () => resolve(false)))
  }

  menu(x: number, y: number, items: MenuItem[]): void {
    this.open({ kind: 'menu', x, y, items, done: () => {} }, () => {})
  }

  picker(options: PickerOptions): void {
    this.open({ kind: 'picker', options, done: () => {} }, () => {})
  }

  /** Show any content in a dialog frame (the settings, for example). */
  custom(title: string, render: () => unknown): void {
    this.open({ kind: 'custom', title, render, done: () => {} }, () => {})
  }

  /** Close the open dialog, as Escape does. */
  close(): void {
    const dialog = this.current.getSnapshot()
    if (!dialog) return
    this.current.set(null)
    this.cancel?.()
  }

  private cancel?: () => void

  private open(dialog: OpenDialog, cancel: () => void): void {
    this.close()
    const done = dialog.done as (value: never) => void
    const settled = {
      ...dialog,
      done: (value: never) => {
        this.cancel = undefined
        this.current.set(null)
        done(value)
      },
    } as OpenDialog
    this.cancel = cancel
    this.current.set(settled)
  }
}
