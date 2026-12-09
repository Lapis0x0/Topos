import { useEffect, useState } from 'react'
import type { Context } from '@topos/cordis'
import { basename, type Backlink } from '../../shared/index.ts'
import { useObservable, useT } from './hooks.ts'
import { MatchLine } from './MatchLine.tsx'

/** The files linking to the file in front, with the lines the links are on. */
export function BacklinksPanel({ ctx }: { ctx: Context }) {
  const t = useT(ctx)
  const layout = useObservable(ctx.workspace.layout)
  const path = layout.tabs.find((tab) => tab.id === layout.active)?.path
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

  if (path === undefined) return <p className="topos-panel-empty">{t('core.backlinks.noFile')}</p>
  const list = backlinks?.path === path ? backlinks.list : null
  if (list === null) return null
  if (list.length === 0) return <p className="topos-panel-empty">{t('core.backlinks.none')}</p>
  return (
    <ul className="topos-search-results topos-backlinks">
      {list.map((backlink) => (
        <li key={backlink.source} className="topos-search-result" data-path={backlink.source}>
          <button type="button" className="topos-search-file" title={backlink.source} onClick={() => ctx.workspace.open(backlink.source)}>
            <span>{basename(backlink.source).replace(/\.md$/i, '')}</span>
          </button>
          {backlink.lines.map((line) => (
            <button
              key={line.line}
              type="button"
              className="topos-search-line"
              onClick={() => ctx.workspace.open(backlink.source, 'page', { line: line.line })}
            >
              <MatchLine line={line} />
            </button>
          ))}
        </li>
      ))}
    </ul>
  )
}
