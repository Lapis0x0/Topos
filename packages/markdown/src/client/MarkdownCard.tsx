import { useEffect, useRef, useState } from 'react'
import {
  isToposError,
  locateSubpath,
  stripBlockId,
  useEmbedChain,
  useObservable,
  useT,
  type CardViewProps,
  type FileMetadata,
} from '@topos/core/client'
import { MarkdownDocument } from './document.ts'
import { mountRendered } from './render.ts'

/**
 * A note at card size: its text rendered, or only the section a heading or
 * block address names. Embeds (`![[note]]`) and whiteboard cards use it; the
 * framework draws the frame and folds a tall card, unless the host draws its
 * own. When the host lets the person edit a whole note in the card, the card
 * is the editor, on the same shared file as every other editor of the note.
 */
export function MarkdownCard(props: CardViewProps) {
  const { target, editable } = props
  const whole = target.scheme === 'path' && target.fragment === undefined
  return editable && whole ? <MarkdownCardEditor {...props} /> : <RenderedCard {...props} />
}

function MarkdownCardEditor({ ctx, path }: CardViewProps) {
  const t = useT(ctx)
  const parent = useRef<HTMLDivElement>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    const doc = new MarkdownDocument({ ctx, path, parent: parent.current!, state: undefined, onStateChange: () => {} })
    doc.open().catch((e: unknown) => {
      setError(
        isToposError(e, 'NOT_FOUND')
          ? t('markdown.error.missing')
          : t('markdown.error.open', { message: e instanceof Error ? e.message : String(e) }),
      )
    })
    return () => void doc.dispose()
    // the editor lives as long as the card; a rename is followed by the shared file model
    // eslint-disable-next-line react-hooks/exhaustive-deps -- created once per card
  }, [ctx])
  return (
    <div className="topos-markdown-card" data-editable="true">
      {error && <p className="topos-card-summary">{error}</p>}
      <div ref={parent} hidden={error !== null} />
    </div>
  )
}

function RenderedCard({ ctx, target, path }: CardViewProps) {
  const t = useT(ctx)
  const chain = useEmbedChain()
  const root = useRef<HTMLDivElement>(null)
  const syntaxes = useObservable(ctx.markdown.syntaxes)
  const [meta, setMeta] = useState<FileMetadata | null | undefined>(undefined)
  const subpath = target.scheme === 'path' ? (target.fragment ?? '') : ''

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
