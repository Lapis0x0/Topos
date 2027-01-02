import type { Context } from '@topos/cordis'
import { createSound, isWindowFocused, once, shouldNotify, type NotificationEvent } from './notifications.ts'
import { openChat } from './open-chat.ts'
import { AGENT_CONFIG, readSettings } from './settings.ts'

/** Tell the person, by sound or the system's notifications, that a conversation waits for them or is done. */
export function agentNotifications(ctx: Context) {
  // the vault's window tells, and has the conversation to go to
  if (ctx.workspace.tabless) return
  const sound = createSound()
  const t = (key: string) => ctx.i18n.t(`agent.chat.notification.${key}`)

  ctx.effect(() => {
    let stopped = false
    const stop = ctx.agent.connection.subscribe('agent/notice', async ({ conversationId, kind, key }) => {
      // read when there is something to tell, not as the app starts
      await ctx.config.ready(AGENT_CONFIG)
      if (stopped) return
      const options = readSettings(ctx).notificationOptions
      const type: NotificationEvent['type'] = kind === 'approval' ? 'approval_required' : 'task_completed'
      if (!shouldNotify(options, type, isWindowFocused())) return
      const title = t(kind === 'approval' ? 'approvalTitle' : 'completedTitle')
      const body = t(kind === 'approval' ? 'approvalBody' : kind === 'error' ? 'completedErrorBody' : 'completedBody')
      const channel = options?.channel ?? 'sound'
      once(key, () => {
        // a sound the browser will not play is not worth a word
        if (channel !== 'system') void sound(type).catch(() => {})
        if (channel === 'sound' || typeof Notification === 'undefined' || Notification.permission !== 'granted') return
        const shown = new Notification(title, { body, tag: key })
        shown.onclick = () => {
          window.focus()
          openChat(ctx, conversationId)
          shown.close()
        }
      })
    })
    return () => {
      stopped = true
      stop()
    }
  }, 'agent.notifications')
}
agentNotifications.inject = ['agent', 'config', 'i18n', 'workspace']
