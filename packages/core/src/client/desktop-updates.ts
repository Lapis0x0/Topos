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
  /** How long the person must have done nothing, in milliseconds, before the page may change under them. Default 10 000. */
  idle?: number
  /** The same while another window is in front. Default 1000. */
  away?: number
}

/** What counts as doing something. */
const ACTIVITY = ['keydown', 'compositionstart', 'compositionupdate', 'pointerdown', 'pointermove', 'wheel'] as const

/** A field with text in it, a new title say, that would be lost with the page. The notes themselves are saved. */
function fillingIn(): boolean {
  const focused = document.activeElement
  return (focused instanceof HTMLInputElement || focused instanceof HTMLTextAreaElement) && focused.value !== ''
}

/**
 * In the installed desktop app, change to a newer build as soon as it is
 * there, at a moment when it is not in the way: nothing typed or pointed at
 * for a while, no dialog open, no field half filled in, everything saved.
 * Tabs, caret and scroll come back with the layout; undo history does not.
 */
export function desktopUpdates(ctx: Context, { bridge, idle = 10_000, away = 1000 }: DesktopUpdatesConfig) {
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
    let last = Date.now()
    let timer: ReturnType<typeof setTimeout> | undefined
    let changing = false
    let stopped = false
    const active = () => (last = Date.now())
    for (const type of ACTIVITY) window.addEventListener(type, active, { capture: true, passive: true })

    /** How long to wait still, in milliseconds. */
    const wait = (now: boolean) => {
      if (now) return 0
      if (ctx.dialogs.current.getSnapshot() || fillingIn()) return away
      return Math.max(0, last + (document.hasFocus() ? idle : away) - Date.now())
    }

    const later = (delay: number) => {
      clearTimeout(timer)
      if (!stopped) timer = setTimeout(() => void change(false), delay)
    }

    const change = async (now: boolean) => {
      if (changing || stopped) return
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
        later(idle)
      } finally {
        changing = false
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
      for (const type of ACTIVITY) window.removeEventListener(type, active, { capture: true })
    }
  }, 'desktop updates')
}
desktopUpdates.inject = ['actions', 'dialogs', 'i18n', 'notifications', 'workspace']
