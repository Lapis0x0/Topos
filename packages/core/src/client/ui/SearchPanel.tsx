import { useEffect, useRef, useState } from 'react'
import type { Context } from '@topos/cordis'
import { basename, dirname, type SearchResult } from '../../shared/index.ts'
import type { PageViewProps } from '../framework/views.ts'
import { useT } from './hooks.ts'
import { MatchLine } from './MatchLine.tsx'

declare module '@topos/cordis' {
  interface Events {
    /** Put the keyboard focus in the search box, searching for `query` when given. */
    'search/open'(query?: string): void
  }
}

/** Show the search view and focus it, searching for `query` when given. Needs `workspace`. */
export function openSearch(ctx: Context, query?: string): void {
  ctx.workspace.show('topos:search')
  // the panel is shown on the next render; focus it after that
  requestAnimationFrame(() => ctx.emit('search/open', query))
}

const title = (path: string) => basename(path).replace(/\.md$/i, '')

/** Full-text search over the vault, answered by the host's metadata index. */
export function SearchPanel({ ctx }: PageViewProps) {
  const t = useT(ctx)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<SearchResult[] | null>(null)
  const [version, setVersion] = useState(0)
  const input = useRef<HTMLInputElement>(null)

  useEffect(
    () =>
      ctx.on('search/open', (next) => {
        if (next !== undefined) setQuery(next)
        input.current?.focus()
        if (next === undefined) input.current?.select()
      }),
    [ctx],
  )
  // results follow edits made anywhere in the vault
  useEffect(() => ctx.remote.subscribe('metadata/changed', () => setVersion((v) => v + 1)), [ctx])
  useEffect(() => {
    if (query.trim() === '') return
    let stale = false
    const timer = setTimeout(() => {
      void ctx.remote
        .service('metadata')
        .search(query)
        .then((found) => {
          if (!stale) setResults(found)
        })
    }, 150)
    return () => {
      stale = true
      clearTimeout(timer)
    }
  }, [ctx, query, version])

  const shown = query.trim() === '' ? null : results
  return (
    <div className="topos-search">
      <input
        ref={input}
        className="topos-search-input"
        type="search"
        placeholder={t('core.search.placeholder')}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      {shown && <p className="topos-search-count">{t('core.search.count', { count: shown.length })}</p>}
      <ul className="topos-search-results">
        {shown?.map((result) => (
          <li key={result.path} className="topos-search-result" data-path={result.path}>
            <button
              type="button"
              className="topos-search-file"
              title={result.path}
              onClick={(event) => ctx.workspace.open(result.path, { newTab: event.metaKey || event.ctrlKey })}
            >
              <span>{title(result.path)}</span>
              {dirname(result.path) && <span className="topos-search-dir">{dirname(result.path)}</span>}
            </button>
            {result.lines.map((line) => (
              <button
                key={line.line}
                type="button"
                className="topos-search-line"
                onClick={(event) =>
                  ctx.workspace.open(result.path, { reveal: { line: line.line }, newTab: event.metaKey || event.ctrlKey })
                }
              >
                <MatchLine line={line} />
              </button>
            ))}
          </li>
        ))}
      </ul>
    </div>
  )
}
