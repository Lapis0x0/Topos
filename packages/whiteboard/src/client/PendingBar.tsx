import { useObservable, useT } from '@topos/core/client'
import type { Context } from '@topos/cordis'
import type { BoardEditCounts } from '../domain/agentEdits.ts'
import type { PendingBoard } from './pending-board.ts'

const KINDS: readonly (keyof BoardEditCounts)[] = ['added', 'changed', 'removed', 'edgesAdded', 'edgesChanged', 'edgesRemoved']

/** At the bottom of a board an agent changed: what it did, to keep or take back. */
export function PendingBar({ ctx, pending }: { ctx: Context; pending: PendingBoard }) {
  const t = useT(ctx)
  const counts = useObservable(pending.counts)
  if (!counts) return null
  const parts = KINDS.filter((kind) => counts[kind] > 0).map((kind) => t(`whiteboard.agentEdits.${kind}`, { count: counts[kind] }))
  return (
    <div className="topos-whiteboard-pending" role="status">
      <button
        type="button"
        className="topos-whiteboard-pending-what"
        title={t('whiteboard.agentEdits.reveal')}
        onClick={() => pending.reveal()}
      >
        {t('whiteboard.agentEdits.what', { what: parts.join(t('whiteboard.agentEdits.and')) })}
      </button>
      <button type="button" className="topos-button" data-size="sm" onClick={() => pending.takeBack()}>
        {t('whiteboard.agentEdits.undo')}
      </button>
      <button type="button" className="topos-button" data-size="sm" data-variant="primary" onClick={() => pending.keep()}>
        {t('whiteboard.agentEdits.keep')}
      </button>
    </div>
  )
}
