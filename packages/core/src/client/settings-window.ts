import type { Context } from '@topos/cordis'
import { topModal } from '@topos/ui'
import type { DesktopBridge } from '../shared/desktop.ts'
import { restartAction, watchActivity } from './desktop-updates.ts'
import { showSettings } from './settings.ts'

/** Where the page of the settings' window keeps the section it is at, so that a reload comes back to it. */
export const SETTINGS_QUERY = 'settings'

/** What takes an Escape before the window does: a menu, a dialog, something held. */
const OPEN = 'dialog[open], [popover]:not([role="tooltip"], [role="status"], [data-exiting]), [data-dragging]'

/** Pressed or typed in this recently, in milliseconds, the page is in use. */
const PAUSE = 500

/**
 * The page of the desktop app's settings window: a client of its own on the
 * same host as the vault's window. What one of them changes is a file of the
 * vault, which the other follows; nothing is passed between the two but where
 * to go.
 */
export function settingsWindow(ctx: Context, { bridge }: { bridge: DesktopBridge }) {
  restartAction(ctx, bridge)
  const at = () => new URL(location.href).searchParams.get(SETTINGS_QUERY) ?? ''
  showSettings(ctx, at())
  const window_ = bridge.settings
  if (!window_) return

  ctx.effect(() => window_.onShow((section) => showSettings(ctx, section)), 'asked for a section')

  ctx.effect(() => {
    const activity = watchActivity()
    const off = window_.onLeave(async (reason) => {
      if (reason === 'update' && (activity.composing() || topModal() || activity.quietFor() < PAUSE)) return false
      // what is typed in a field counts once it is left
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
      await new Promise((handled) => setTimeout(handled))
      await ctx.parallel('client/saving')
      return true
    })
    return () => {
      off()
      activity.stop()
    }
  }, 'the settings are about to go')

  ctx.effect(() => {
    let taken = false
    // looked at before anyone answers the key: what it closes is gone after
    const before = (event: KeyboardEvent) => void (taken = event.key === 'Escape' && document.querySelector(OPEN) !== null)
    const after = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return
      const mod = bridge.platform === 'darwin' ? event.metaKey : event.ctrlKey
      const close = event.key === 'Escape' ? !taken : mod && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'w'
      if (!close) return
      event.preventDefault()
      void window_.close()
    }
    window.addEventListener('keydown', before, true)
    window.addEventListener('keydown', after)
    return () => {
      window.removeEventListener('keydown', before, true)
      window.removeEventListener('keydown', after)
    }
  }, 'the keys that close the settings')
}
settingsWindow.inject = ['actions', 'i18n', 'settings', 'workspace']
