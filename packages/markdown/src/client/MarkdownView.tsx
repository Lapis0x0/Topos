import { useEffect, useRef, useState } from 'react'
import { isToposError, useT, type PageViewProps } from '@topos/core/client'
import { MarkdownDocument, type MarkdownViewState } from './document.ts'

/** The page view of a Markdown file: the live-preview editor, saving as you type. */
export function MarkdownView({ ctx, path, state, onStateChange, active, reveal }: PageViewProps<MarkdownViewState>) {
  const t = useT(ctx)
  const parent = useRef<HTMLDivElement>(null)
  const document = useRef<MarkdownDocument | null>(null)
  const [error, setError] = useState<string | null>(null)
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
    doc.open().catch((e: unknown) => {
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
    // The editor is created once per tab; later prop changes are applied below.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the document object owns the editor for the tab's lifetime
  }, [ctx])

  useEffect(() => document.current?.setPath(path), [path])
  useEffect(() => {
    if (reveal?.line !== undefined) document.current?.reveal(reveal.line)
  }, [reveal])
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
    </div>
  )
}
