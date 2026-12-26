import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { isToposError, usePageTitleShown, useT, type PageViewProps } from '@topos/core/client'
import { MarkdownDocument, type MarkdownViewState } from './document.ts'
import { NoteTitle } from './NoteTitle.tsx'

/** The page view of a Markdown file: its name as the title, and the live-preview editor, saving as you type. */
export function MarkdownView({ ctx, path, state, onStateChange, active, reveal }: PageViewProps<MarkdownViewState>) {
  const t = useT(ctx)
  const parent = useRef<HTMLDivElement>(null)
  const document = useRef<MarkdownDocument | null>(null)
  const [error, setError] = useState<string | null>(null)
  // the element that scrolls, once the editor is there: the title goes in it, above the text
  const [scroller, setScroller] = useState<HTMLElement | null>(null)
  const latest = useRef(onStateChange)
  useEffect(() => {
    latest.current = onStateChange
  }, [onStateChange])

  useEffect(() => {
    const doc = new MarkdownDocument({
      ctx,
      path,
      parent: parent.current!,
      state,
      onStateChange: (s) => latest.current(s),
    })
    document.current = doc
    const opened = doc.open().then(() => {
      if (document.current === doc) setScroller(doc.view!.view.scrollDOM)
    })
    opened.catch((e: unknown) => {
      setError(
        isToposError(e, 'NOT_FOUND')
          ? t('markdown.error.missing')
          : t('markdown.error.open', { message: e instanceof Error ? e.message : String(e) }),
      )
    })
    return () => {
      document.current = null
      void doc.dispose()
    }
    // The editor is created once per tab. A rename does not recreate it: the shared file model follows the new path.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the document object owns the editor for the tab's lifetime
  }, [ctx])

  useEffect(() => {
    if (reveal?.line !== undefined) document.current?.reveal(reveal.line)
  }, [reveal])
  // the breadcrumb names the note once its title has scrolled away
  const [titleShown, setTitleShown] = useState(true)
  useEffect(() => {
    if (!scroller) return
    const update = () => setTitleShown(scroller.scrollTop < 40)
    update()
    scroller.addEventListener('scroll', update, { passive: true })
    return () => scroller.removeEventListener('scroll', update)
  }, [scroller])
  usePageTitleShown(titleShown && error === null)

  // the text starts below the title, however many lines that has
  const onTitleHeight = useCallback((height: number) => {
    parent.current?.style.setProperty('--topos-note-title-height', `${height}px`)
    document.current?.shown()
  }, [])

  useEffect(() => {
    if (active) document.current?.shown()
  }, [active])

  return (
    <div className="topos-markdown">
      {error && (
        <p className="topos-markdown-error" role="alert">
          {error}
        </p>
      )}
      <div ref={parent} className="topos-markdown-editor" hidden={error !== null} />
      {scroller &&
        createPortal(
          <NoteTitle
            ctx={ctx}
            path={path}
            focusRequest={reveal?.title ? reveal.seq : undefined}
            flush={async () => document.current?.flush()}
            onLeave={() => document.current?.view?.view.focus()}
            onHeight={onTitleHeight}
          />,
          scroller,
        )}
    </div>
  )
}
