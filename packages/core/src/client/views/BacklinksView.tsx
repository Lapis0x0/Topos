import { useEffect, useState } from 'react'
import type { Backlink } from '../../shared/index.ts'
import { AddressRow } from '../framework/AddressViews.tsx'
import type { PageViewProps } from '../framework/views.ts'
import { PageFooter, PageStatus } from '../layout/PageShell.tsx'
import { useT } from '../ui/hooks.ts'
import { Snippet } from './Snippet.tsx'

/** `topos:backlinks?of=<note>`: the notes linking to the note, with the lines the links are on. The framework fills `of` while it follows. */
export function BacklinksView({ ctx, target }: PageViewProps) {
  const t = useT(ctx)
  const path = target.scheme === 'topos' ? target.params.of : undefined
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

  if (path === undefined) return <PageStatus status="empty" title={t('core.backlinks.noFile')} />
  const list = backlinks?.path === path ? backlinks.list : null
  if (list === null) return <PageStatus status="loading" />
  if (list.length === 0)
    return <PageStatus status="empty" icon="link" title={t('core.backlinks.none')} description={t('core.backlinks.hint')} />
  const total = list.reduce((sum, backlink) => sum + backlink.links.length, 0)
  return (
    <div className="topos-results topos-backlinks" role="list">
      {list.map((backlink) => (
        <div key={backlink.source} className="topos-result" role="listitem" data-path={backlink.source}>
          <AddressRow
            address={backlink.source}
            trailing="location"
            onClick={(event) => ctx.workspace.open(backlink.source, { newTab: event.metaKey || event.ctrlKey })}
          />
          {backlink.lines.map((line) => (
            <Snippet
              key={line.line}
              line={line}
              onOpen={(newTab) => ctx.workspace.open(backlink.source, { reveal: { line: line.line }, newTab })}
            />
          ))}
        </div>
      ))}
      <PageFooter>
        <span>{t('core.backlinks.count', { count: total })}</span>
      </PageFooter>
    </div>
  )
}
