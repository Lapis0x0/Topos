import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Context } from '@topos/cordis'
import { Row, useFlip } from '@topos/ui'
import type { HeadingRef } from '../../shared/index.ts'
import type { PageViewProps } from '../framework/views.ts'
import { PageStatus } from '../layout/PageShell.tsx'
import { useSelector, useT } from '../ui/hooks.ts'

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

/** The outline's rows, in pixels: `--topos-row-height`. */
const ROW = 28

/** The index of the last heading at or above `line`; -1 above the first. */
export function headingAt(headings: readonly OutlineEntry[], line: number | undefined): number {
  if (line === undefined) return -1
  return headings.findLastIndex((entry) => entry.line <= line)
}

/**
 * Headings indented by level; clicking one scrolls the note there. A mark
 * slides along to the heading being read in the current tab, and a long
 * outline scrolls to keep it in sight.
 */
export function OutlineList({ ctx, path, headings }: { ctx: Context; path: string; headings: OutlineEntry[] }) {
  const top = Math.min(...headings.map(({ heading }) => heading.level))
  const list = useRef<HTMLDivElement>(null)
  const tab = useSelector(ctx.workspace.layout, () => {
    const current = ctx.workspace.current()
    return current?.address === path ? current.id : undefined
  })
  const at = useSelector(ctx.workspace.reading, (reading) => (tab === undefined ? -1 : headingAt(headings, reading.get(tab))))
  useFlip(list, { enter: false, watch: at })
  useLayoutEffect(() => {
    if (at < 0) return
    let box = list.current!.parentElement
    while (box && !(box.scrollHeight > box.clientHeight && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement
    if (!box) return
    // with a row to spare, so what comes next shows too
    const row = list.current!.getBoundingClientRect().top + at * ROW
    const view = box.getBoundingClientRect()
    const above = row - ROW - view.top
    const below = row + 2 * ROW - view.bottom
    if (above < 0) box.scrollBy({ top: above })
    else if (below > 0) box.scrollBy({ top: below })
  }, [at])
  return (
    <div ref={list} className="topos-outline" role="list">
      <span
        className="topos-outline-mark"
        aria-hidden="true"
        data-flip="mark"
        data-shown={at >= 0 || undefined}
        style={{ top: Math.max(0, at) * ROW + 6 }}
      />
      {headings.map(({ heading, line }, index) => (
        <Row
          key={`${heading.from}`}
          role="listitem"
          title={heading.text}
          depth={heading.level - top}
          data-line={line}
          aria-current={index === at ? 'location' : undefined}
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
  return <OutlineList key={path} ctx={ctx} path={path} headings={headings} />
}
