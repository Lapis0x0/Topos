import type { Context } from '@topos/cordis'
import { useRef } from 'react'
import { Button, IconButton, useFlip } from '@topos/ui'
import type { Notice } from '../notifications.ts'
import { useObservable, useT } from './hooks.ts'

/**
 * The notices of `ctx.notifications`, stacked in the bottom corner of the
 * window. The live region stays mounted, so screen readers hear the first
 * notice too and a dismissed one can fade out while the rest close the gap.
 */
export function Notices({ ctx }: { ctx: Context }) {
  const notices = useObservable(ctx.notifications.list)
  const ref = useRef<HTMLDivElement>(null)
  // the stylesheet rises a notice in; this slides the others and fades one out
  useFlip(ref, { size: 'panel', enter: false })
  return (
    <div ref={ref} className="topos-notices" role="status" aria-live="polite">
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
    <div className="topos-notice" data-tone={notice.tone} data-flip={notice.id}>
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
