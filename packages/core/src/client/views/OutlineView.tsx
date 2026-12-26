import { useEffect, useState } from 'react'
import type { Context } from '@topos/cordis'
import { Row } from '@topos/ui'
import type { HeadingRef } from '../../shared/index.ts'
import type { PageViewProps } from '../framework/views.ts'
import { PageStatus } from '../layout/PageShell.tsx'
import { useT } from '../ui/hooks.ts'

export interface OutlineEntry {
  heading: HeadingRef
  line: number
}

/** A note's headings, kept up to date; undefined while they are on their way. */
export function useOutline(ctx: Context, path: string | undefined): OutlineEntry[] | undefined {
  const [outline, setOutline] = useState<{ path: string; headings: OutlineEntry[] } | null>(null)
  const [version, setVersion] = useState(0)

  useEffect(() => ctx.remote.subscribe('metadata/changed', () => setVersion((v) => v + 1)), [ctx])
  useEffect(() => {
    if (path === undefined) return
    let stale = false
    void ctx.remote
      .service('metadata')
      .get(path)
      .then((meta) => {
        if (stale) return
        const lineOf = (offset: number) => (meta?.text.slice(0, offset).match(/\n/g) ?? []).length
        setOutline({ path, headings: (meta?.headings ?? []).map((heading) => ({ heading, line: lineOf(heading.from) })) })
      })
    return () => {
      stale = true
    }
  }, [ctx, path, version])

  return outline && outline.path === path ? outline.headings : undefined
}

/** Headings indented by level; clicking one scrolls the note there. */
export function OutlineList({ ctx, path, headings }: { ctx: Context; path: string; headings: OutlineEntry[] }) {
  const top = Math.min(...headings.map(({ heading }) => heading.level))
  return (
    <div className="topos-outline" role="list">
      {headings.map(({ heading, line }) => (
        <Row
          key={`${heading.from}`}
          role="listitem"
          title={heading.text}
          depth={heading.level - top}
          data-line={line}
          onClick={(event) => ctx.workspace.open(path, { reveal: { line }, newTab: event.metaKey || event.ctrlKey })}
        />
      ))}
    </div>
  )
}

/** `topos:outline?of=<note>`: the note's headings on their own. */
export function OutlineView({ ctx, target }: PageViewProps) {
  const t = useT(ctx)
  const path = target.scheme === 'topos' ? target.params.of : undefined
  const headings = useOutline(ctx, path)
  if (path === undefined) return <PageStatus status="empty" title={t('core.backlinks.noFile')} />
  if (headings === undefined) return <PageStatus status="loading" />
  if (headings.length === 0) return <PageStatus status="empty" icon="outline" title={t('core.outline.none')} />
  return <OutlineList ctx={ctx} path={path} headings={headings} />
}
