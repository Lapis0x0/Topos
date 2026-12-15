import type { Context } from '@topos/cordis'
import { Button, IconButton } from '@topos/ui'
import type { Notice } from '../notifications.ts'
import { useObservable, useT } from './hooks.ts'

/** The notices of `ctx.notifications`, stacked in the bottom corner of the window. */
export function Notices({ ctx }: { ctx: Context }) {
  const notices = useObservable(ctx.notifications.list)
  if (notices.length === 0) return null
  return (
    <div className="topos-notices" role="status" aria-live="polite">
      {notices.map((notice) => (
        <NoticeView key={notice.id} ctx={ctx} notice={notice} />
      ))}
    </div>
  )
}

function NoticeView({ ctx, notice }: { ctx: Context; notice: Notice }) {
  const t = useT(ctx)
  const { action } = notice
  const run = action && { targets: action.targets ?? [] }
  const found = action && ctx.actions.get(action.id)
  return (
    <div className="topos-notice" data-tone={notice.tone}>
      <span className="topos-notice-message">{notice.message}</span>
      {action && found && run && (
        <Button
          size="sm"
          onClick={() => {
            ctx.notifications.dismiss(notice.id)
            ctx.actions.run(action.id, run)
          }}
        >
          {action.label ?? found.title(run)}
        </Button>
      )}
      <IconButton icon="close" size="sm" label={t('core.dialog.close')} onClick={() => ctx.notifications.dismiss(notice.id)} />
    </div>
  )
}
