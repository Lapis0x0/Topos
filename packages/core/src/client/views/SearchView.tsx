import { useEffect, useRef, useState } from 'react'
import type { Context } from '@topos/cordis'
import { TextField } from '@topos/ui'
import type { SearchResult } from '../../shared/index.ts'
import { AddressRow } from '../framework/AddressViews.tsx'
import type { PageViewProps } from '../framework/views.ts'
import { PageFooter, PageStatus, PageToolbar } from '../layout/PageShell.tsx'
import { useT } from '../ui/hooks.ts'
import { Snippet } from './Snippet.tsx'

declare module '@topos/cordis' {
  interface Events {
    /** Put the keyboard focus in the search box, searching for `query` when given. */
    'search/open'(query?: string): void
  }
}

/** Show the search view and focus it, searching for `query` when given. Needs `workspace`. */
export function openSearch(ctx: Context, query?: string): void {
  ctx.workspace.show('topos:search')
  // the view is shown on the next render; focus it after that
  requestAnimationFrame(() => ctx.emit('search/open', query))
}

interface SearchState {
  query?: string
}

/** `topos:search`: full-text search over the vault, answered by the host's metadata index. */
export function SearchView({ ctx, state, onStateChange }: PageViewProps<SearchState>) {
  const t = useT(ctx)
  const [query, setQuery] = useState(state?.query ?? '')
  const [found, setFound] = useState<{ query: string; results: SearchResult[]; ms: number } | null>(null)
  const [version, setVersion] = useState(0)
  const field = useRef<HTMLDivElement>(null)

  useEffect(
    () =>
      ctx.on('search/open', (next) => {
        if (next !== undefined) setQuery(next)
        const input = field.current?.querySelector('input')
        input?.focus()
        if (next === undefined) input?.select()
      }),
    [ctx],
  )
  useEffect(() => onStateChange({ query }), [query, onStateChange])
  // results follow edits made anywhere in the vault
  useEffect(() => ctx.remote.subscribe('metadata/changed', () => setVersion((v) => v + 1)), [ctx])
  useEffect(() => {
    if (query.trim() === '') return
    let stale = false
    const timer = setTimeout(() => {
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
  }, [ctx, query, version])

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
