import { useEffect, useRef, useState } from 'react'
import type { Context } from '@topos/cordis'
import { TextField } from '@topos/ui'
import { parseAddress, toposAddress, type SearchResult } from '../../shared/index.ts'
import { AddressRow } from '../framework/AddressViews.tsx'
import type { PageViewProps } from '../framework/views.ts'
import { PageFooter, PageStatus, PageToolbar } from '../layout/PageShell.tsx'
import { useT } from '../ui/hooks.ts'
import { Snippet } from './Snippet.tsx'

/** The address of a search: `topos:search?q=<query>`. */
export const searchAddress = (query = '') => toposAddress('search', '', query ? { q: query } : {})

const isSearch = (address: string) => {
  try {
    const target = parseAddress(address)
    return target.scheme === 'topos' && target.type === 'search'
  } catch {
    return false
  }
}

/** Show the search view and put the focus in its box, searching for `query` when given. Needs `workspace`. */
export function openSearch(ctx: Context, query?: string): void {
  const tab = ctx.workspace.findTab(isSearch)
  const id = tab ? tab.id : ctx.workspace.open(searchAddress(query), { newTab: true })
  if (tab && query !== undefined) ctx.workspace.replaceAddress(id, searchAddress(query))
  ctx.workspace.showTab(id)
  ctx.workspace.reveal(id, { focus: true, select: query === undefined })
}

/**
 * `topos:search?q=<query>`: full-text search over the vault, answered by the
 * host's metadata index. The query is in the address, so a search can be
 * linked, pinned and stepped back to; the box writes it there as you type.
 */
export function SearchView({ ctx, target, setAddress, reveal }: PageViewProps) {
  const t = useT(ctx)
  const committed = target.scheme === 'topos' ? (target.params.q ?? '') : ''
  const [query, setQuery] = useState(committed)
  const [seen, setSeen] = useState(committed)
  // the address changed from outside (a tag clicked, back or forward): show its query
  if (committed !== seen) {
    setSeen(committed)
    setQuery(committed)
  }
  const [found, setFound] = useState<{ query: string; results: SearchResult[]; ms: number } | null>(null)
  const [version, setVersion] = useState(0)
  const field = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!reveal?.focus) return
    const frame = requestAnimationFrame(() => {
      const input = field.current?.querySelector('input')
      input?.focus()
      if (reveal.select) input?.select()
    })
    return () => cancelAnimationFrame(frame)
  }, [reveal])
  // results follow edits made anywhere in the vault
  useEffect(() => ctx.remote.subscribe('metadata/changed', () => setVersion((v) => v + 1)), [ctx])
  useEffect(() => {
    if (query.trim() === '') return
    let stale = false
    const timer = setTimeout(() => {
      if (query !== committed) setAddress(searchAddress(query))
      const started = performance.now()
      void ctx.remote
        .service('metadata')
        .search(query)
        .then((results) => {
          if (!stale) setFound({ query, results, ms: Math.round(performance.now() - started) })
        })
    }, 150)
    return () => {
      stale = true
      clearTimeout(timer)
    }
  }, [ctx, query, version, committed, setAddress])

  const shown = query.trim() === '' ? null : found
  const total = shown?.results.reduce((sum, result) => sum + result.count, 0) ?? 0
  return (
    <div className="topos-search">
      <PageToolbar>
        <div ref={field} className="topos-search-field">
          <TextField
            label={t('core.search.title')}
            showLabel={false}
            placeholder={t('core.search.placeholder')}
            value={query}
            onChange={setQuery}
          />
        </div>
      </PageToolbar>
      {query.trim() === '' ? (
        <PageStatus status="empty" icon="search" title={t('core.search.prompt')} description={t('core.search.hint')} />
      ) : !shown ? (
        <PageStatus status="loading" />
      ) : shown.results.length === 0 ? (
        <PageStatus status="empty" title={t('core.search.none', { query: shown.query })} description={t('core.search.noneHint')} />
      ) : (
        <div className="topos-results" role="list">
          {shown.results.map((result) => (
            <div key={result.path} className="topos-result" role="listitem" data-path={result.path}>
              <AddressRow
                address={result.path}
                trailing={{ kind: 'count', value: result.count }}
                onClick={(event) => ctx.workspace.open(result.path, { newTab: event.metaKey || event.ctrlKey })}
              />
              {result.lines.map((line) => (
                <Snippet
                  key={line.line}
                  line={line}
                  onOpen={(newTab) => ctx.workspace.open(result.path, { reveal: { line: line.line }, newTab })}
                />
              ))}
            </div>
          ))}
        </div>
      )}
      {shown && shown.results.length > 0 && (
        <PageFooter>
          <span>{t('core.search.count', { files: shown.results.length, count: total })}</span>
          <span>{shown.ms} ms</span>
        </PageFooter>
      )}
    </div>
  )
}
