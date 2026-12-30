import type { Context } from '@topos/cordis'
import type { DesktopBridge } from '../shared/desktop.ts'

declare module '@topos/cordis' {
  interface Events {
    /**
     * The page is about to be replaced: write what is not saved yet.
     * Rejecting keeps the page.
     * @mode parallel
     */
    'client/saving'(): Promise<void>
  }
}

export interface DesktopUpdatesConfig {
  bridge: Pick<DesktopBridge, 'updateState' | 'prepareUpdate' | 'applyUpdate' | 'restart' | 'onUpdate'>
  /** How long after the last key or click the page may change, in milliseconds: no key is lost on the way. Default 500. */
  pause?: number
}

/** What is not to be cut off half way. */
const ACTIVITY = ['keydown', 'keyup', 'pointerdown', 'pointerup'] as const
/** How long until another look, in milliseconds, while something is half done or could not be saved. */
const AGAIN = 1000

/** A field with text in it, a new title say, that would be lost with the page. The notes themselves are saved. */
function fillingIn(): boolean {
  const focused = document.activeElement
  return (focused instanceof HTMLInputElement || focused instanceof HTMLTextAreaElement) && focused.value !== ''
}

/**
 * In the installed desktop app, change to a newer build as soon as it is
 * there. It waits only for what would be lost: a key being typed, a word being
 * composed, an open dialog, a field half filled in, a note not saved.
 * Tabs, caret and scroll come back with the layout; undo history does not.
 */
export function desktopUpdates(ctx: Context, { bridge, pause = 500 }: DesktopUpdatesConfig) {
  ctx.actions.register({
    id: 'app.restart',
    title: () => ctx.i18n.t('core.command.restart'),
    group: 'open',
    run: () => bridge.restart(),
  })

  // the page before this one had the caret in its note
  const url = new URL(location.href)
  if (url.searchParams.has('focus')) {
    url.searchParams.delete('focus')
    history.replaceState(null, '', url)
    const address = ctx.workspace.current()?.address
    if (address && !address.startsWith('topos:')) ctx.workspace.open(address, { reveal: { focus: true } })
  }

  ctx.effect(() => {
    let last = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    let changing = false
    /** Another build came while one was being prepared. */
    let another = false
    let stopped = false
    let composing = false
    const active = () => (last = Date.now())
    const compose = (event: Event) => {
      composing = event.type === 'compositionstart'
      active()
    }
    const listen = (act: 'addEventListener' | 'removeEventListener') => {
      for (const type of ACTIVITY) window[act](type, active, true)
      for (const type of ['compositionstart', 'compositionend']) window[act](type, compose, true)
    }
    listen('addEventListener')

    /** How long to wait still, in milliseconds. */
    const wait = (now: boolean) => {
      if (now) return 0
      if (composing || ctx.dialogs.current.getSnapshot() || fillingIn()) return AGAIN
      return Math.max(0, last + pause - Date.now())
    }

    const later = (delay: number) => {
      clearTimeout(timer)
      if (!stopped) timer = setTimeout(() => void change(false), delay)
    }

    const change = async (now: boolean) => {
      if (stopped) return
      if (changing) {
        another = true
        return
      }
      if (wait(now) > 0) return later(wait(now))
      changing = true
      try {
        if (!(await bridge.prepareUpdate())) return
        // starting it took a moment: is it still a good one?
        if (wait(now) > 0) return later(wait(now))
        await ctx.parallel('client/saving')
        if (wait(now) > 0) return later(wait(now))
        await bridge.applyUpdate(document.activeElement instanceof HTMLElement && document.activeElement.isContentEditable)
      } catch (error) {
        ctx.logger('updates').warn('kept this build for now: %s', error)
        later(AGAIN)
      } finally {
        changing = false
        if (another) {
          another = false
          later(0)
        }
      }
    }

    const off = bridge.onUpdate((now) => void change(now))
    void bridge.updateState().then(({ waiting, restartNeeded }) => {
      if (stopped) return
      if (waiting) void change(false)
      else if (restartNeeded) ctx.notifications.show({ message: ctx.i18n.t('core.update.restart'), action: { id: 'app.restart' } })
    })
    return () => {
      stopped = true
      off()
      clearTimeout(timer)
      listen('removeEventListener')
    }
  }, 'desktop updates')
}
desktopUpdates.inject = ['actions', 'dialogs', 'i18n', 'notifications', 'workspace']
