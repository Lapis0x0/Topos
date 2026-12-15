import { useEffect, useRef, useState } from 'react'
import { locateSubpath, stripBlockId, useEmbedChain, useObservable, useT, type CardViewProps, type FileMetadata } from '@topos/core/client'
import { mountRendered } from './render.ts'

/**
 * A note at card size: its text rendered read-only, or only the section a
 * heading or block address names. Embeds (`![[note]]`) and whiteboard cards
 * use it; the framework draws the frame and folds a tall card.
 */
export function MarkdownCard({ ctx, target, path }: CardViewProps) {
  const t = useT(ctx)
  const chain = useEmbedChain()
  const root = useRef<HTMLDivElement>(null)
  const syntaxes = useObservable(ctx.markdown.syntaxes)
  const [meta, setMeta] = useState<FileMetadata | null | undefined>(undefined)
  const subpath = target.scheme === 'path' ? (target.block !== undefined ? `^${target.block}` : (target.heading ?? '')) : ''

  useEffect(() => {
    let current = true
    const load = () =>
      ctx.remote
        .service('metadata')
        .get(path)
        .then(
          (next) => current && setMeta(next),
          (error: unknown) => {
            ctx.logger('markdown').warn(error)
            if (current) setMeta(null)
          },
        )
    void load()
    const off = ctx.on('fs/changed', (changes) => {
      if (changes.some((change) => change.path === path)) void load()
    })
    return () => {
      current = false
      off()
    }
  }, [ctx, path])

  const section = meta ? locateSubpath(meta, subpath) : null
  let text: string | undefined
  if (meta && section) {
    text = meta.text.slice(section.from, section.to)
    if (subpath.startsWith('^')) text = stripBlockId(text)
  }

  useEffect(() => {
    if (text === undefined || !root.current) return
    return mountRendered(ctx, root.current, text, { sourcePath: path, embedChain: chain })
  }, [ctx, text, path, chain, syntaxes])

  if (meta === undefined) return null
  if (text === undefined) {
    return (
      <p className="topos-card-summary">
        {meta ? t('markdown.card.noSection', { name: subpath.replace(/^\^/, '') }) : t('markdown.error.missing')}
      </p>
    )
  }
  return <div ref={root} className="topos-markdown-card" />
}
