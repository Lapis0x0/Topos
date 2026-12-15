import { useEffect, useRef } from 'react'
import type { Context } from '@topos/cordis'
import { useObservable } from '@topos/core/client'
import { mountRendered } from './render.ts'

/**
 * Markdown shown read-only, rendered statically with every registered syntax
 * and post-processor. Re-renders when the text or the syntaxes change.
 */
export function MarkdownPreview({
  ctx,
  text,
  sourcePath,
  className,
}: {
  ctx: Context
  text: string
  sourcePath: string
  className?: string
}) {
  const root = useRef<HTMLDivElement>(null)
  const syntaxes = useObservable(ctx.markdown.syntaxes)
  useEffect(() => mountRendered(ctx, root.current!, text, { sourcePath, embedChain: [sourcePath] }), [ctx, text, sourcePath, syntaxes])
  return <div ref={root} className={className} />
}
