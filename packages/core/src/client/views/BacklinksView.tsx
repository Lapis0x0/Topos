import { useEffect, useState } from 'react'
import type { Context } from '@topos/cordis'
import type { Backlink } from '../../shared/index.ts'
import { expandInto } from '../framework/expand.ts'
import { AddressRow } from '../framework/AddressViews.tsx'
import type { PageViewProps } from '../framework/views.ts'
import { PageFooter, PageStatus } from '../layout/PageShell.tsx'
import { useT } from '../ui/hooks.ts'
import type { OpenOptions } from '../workspace.ts'
import { Snippet } from './Snippet.tsx'

/** The notes linking to a file, kept up to date; undefined while they are on their way. */
export function useBacklinks(ctx: Context, path: string | undefined): Backlink[] | undefined {
  const [backlinks, setBacklinks] = useState<{ path: string; list: Backlink[] } | null>(null)
  const [version, setVersion] = useState(0)

  useEffect(() => ctx.remote.subscribe('metadata/changed', () => setVersion((v) => v + 1)), [ctx])
  useEffect(() => {
    if (path === undefined) return
    let stale = false
    void ctx.remote
      .service('metadata')
      .backlinks(path)
      .then((list) => {
        if (!stale) setBacklinks({ path, list })
      })
    return () => {
      stale = true
    }
  }, [ctx, path, version])

  return backlinks && backlinks.path === path ? backlinks.list : undefined
}

/** How many links a list of backlinks holds; one note may link several times. */
export const countLinks = (list: readonly Backlink[]) => list.reduce((sum, backlink) => sum + backlink.links.length, 0)

/** How many lines of one linking note show at first. */
const FEW = 3

/** The linking notes, each with the lines its links are on. */
export function BacklinksList({ ctx, list }: { ctx: Context; list: readonly Backlink[] }) {
  const t = useT(ctx)
  // notes shown with every line; the others leave room for the notes after them
  const [whole, setWhole] = useState<ReadonlySet<string>>(new Set())
  // a backlink already shows part of its note, so the note grows out of it
  const open = (element: Element, source: string, options: OpenOptions) => {
    if (options.newTab) return void ctx.workspace.open(source, options)
    expandInto(element.closest('.topos-result')!, () => ctx.workspace.open(source, options))
  }
  return (
    <div className="topos-results topos-backlinks" role="list">
      {list.map((backlink) => (
        <div key={backlink.source} className="topos-result" role="listitem" title={backlink.source} data-path={backlink.source}>
          <AddressRow
            address={backlink.source}
            onClick={(event) => open(event.currentTarget, backlink.source, { newTab: event.metaKey || event.ctrlKey })}
          />
          {(whole.has(backlink.source) ? backlink.lines : backlink.lines.slice(0, FEW)).map((line) => (
            <Snippet
              key={line.line}
              line={line}
              plainLinks
              onOpen={(newTab, element) => open(element, backlink.source, { reveal: { line: line.line }, newTab })}
            />
          ))}
          {backlink.lines.length > FEW && !whole.has(backlink.source) && (
            <button type="button" className="topos-results-more" onClick={() => setWhole(new Set(whole).add(backlink.source))}>
              {t('core.backlinks.more', { count: backlink.lines.length - FEW })}
            </button>
          )}
        </div>
      ))}
    </div>
  )
}

/** `topos:backlinks?of=<note>`: the notes linking to the note, on their own. The framework fills `of` while it follows. */
export function BacklinksView({ ctx, target }: PageViewProps) {
  const t = useT(ctx)
  const path = target.scheme === 'topos' ? target.params.of : undefined
  const list = useBacklinks(ctx, path)
  if (path === undefined) return <PageStatus status="empty" title={t('core.backlinks.noFile')} />
  if (list === undefined) return <PageStatus status="loading" />
  if (list.length === 0)
    return <PageStatus status="empty" icon="link" title={t('core.backlinks.none')} description={t('core.backlinks.hint')} />
  return (
    <>
      <BacklinksList ctx={ctx} list={list} />
      <PageFooter>
        <span>{t('core.backlinks.count', { files: list.length, count: countLinks(list) })}</span>
      </PageFooter>
    </>
  )
}
