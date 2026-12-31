import { useEffect, useRef, useState } from 'react'
import { PageStatus, isToposError, useT, type PageViewProps } from '@topos/core/client'
import { BoardTooltips } from './BoardTooltips.tsx'
import { PendingBar } from './PendingBar.tsx'
import type { PendingBoard } from './pending-board.ts'
import { BoardView } from './board-view.ts'

/** The page view of a `.yoloboard` file. */
export function BoardPage({ ctx, path, active, reveal }: PageViewProps) {
  const t = useT(ctx)
  const element = useRef<HTMLDivElement>(null)
  const view = useRef<BoardView | null>(null)
  const [error, setError] = useState<string | null>(null)
  /** The file has been read. */
  const [shown, setShown] = useState(false)
  const [pending, setPending] = useState<PendingBoard | null>(null)

  useEffect(() => {
    const board = new BoardView(ctx.whiteboard, element.current!, path)
    view.current = board
    setPending(board.pending)
    board.open().then(
      () => view.current === board && setShown(true),
      (e: unknown) => {
        if (view.current !== board) return
        setError(
          isToposError(e, 'NOT_FOUND')
            ? t('whiteboard.error.missing')
            : t('whiteboard.error.open', { message: e instanceof Error ? e.message : String(e) }),
        )
      },
    )
    return () => {
      setShown(false)
      setPending(null)
      view.current = null
      board.dispose()
    }
    // A rename does not make another board: its file follows the new path (BoardFiles).
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the board lives as long as the page
  }, [ctx])

  useEffect(() => {
    if (!active || !shown) return
    view.current?.canvas.onResize()
    // the board's keys and paste work as soon as it is in front, unless the person is typing somewhere
    if (!document.activeElement?.closest('input, textarea, [contenteditable="true"]')) view.current?.canvas.focus()
  }, [active, reveal, shown])

  const line = reveal?.line
  const asked = reveal?.seq
  useEffect(() => {
    if (shown && line !== undefined) view.current?.reveal(line)
  }, [shown, line, asked])

  return (
    <>
      {error !== null && <PageStatus status="error" title={error} />}
      <div ref={element} className="topos-whiteboard-page" hidden={error !== null} />
      {pending && error === null && <PendingBar ctx={ctx} pending={pending} />}
      <BoardTooltips board={element} />
    </>
  )
}
