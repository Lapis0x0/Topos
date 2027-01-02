import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import type { Context } from '@topos/cordis'
import { TextField } from '@topos/ui'
import { parseAddress, toposAddress, type SearchResult } from '../../shared/index.ts'
import { AddressRow } from '../framework/AddressViews.tsx'
import type { PageViewProps } from '../framework/views.ts'
import { PageFooter, PageStatus, PageToolbar } from '../layout/PageShell.tsx'
import { useT } from '../ui/hooks.ts'
import { Snippet } from './Snippet.tsx'

/** The most lines of one file shown when all are asked for. */
const ALL = 1000

/** How many matches the lines sent of a file hold. */
const shownIn = (result: SearchResult) => result.lines.reduce((sum, line) => sum + line.ranges.length, 0)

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
 * The search's box. Its own component because the toolbar takes its content only after the view is mounted:
 * an effect of the view would find no box yet.
 */
function SearchField({
  ctx,
  fieldRef,
  value,
  onChange,
  reveal,
}: {
  ctx: Context
  fieldRef: RefObject<HTMLDivElement | null>
  value: string
  onChange: (value: string) => void
  reveal: PageViewProps['reveal']
}) {
  const t = useT(ctx)
  // before the next key: what is typed right after the key that opened the search belongs in the box
  useLayoutEffect(() => {
    if (!reveal?.focus) return
    const input = fieldRef.current?.querySelector('input')
    input?.focus()
    if (reveal.select) input?.select()
  }, [fieldRef, reveal])
  return (
    <div ref={fieldRef} className="topos-search-field">
      <TextField
        label={t('core.search.title')}
        showLabel={false}
        placeholder={t('core.search.placeholder')}
        value={value}
        onChange={onChange}
      />
    </div>
  )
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
  const [found, setFound] = useState<{ query: string; results: SearchResult[] } | null>(null)
  const [version, setVersion] = useState(0)
  // the query whose results are shown with every line
  const [whole, setWhole] = useState<string | null>(null)
  const list = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLDivElement>(null)

  // results follow edits made anywhere in the vault
  useEffect(() => ctx.remote.subscribe('metadata/changed', () => setVersion((v) => v + 1)), [ctx])
  useEffect(() => {
    if (query.trim() === '') return
    let stale = false
    const timer = setTimeout(() => {
      if (query !== committed) setAddress(searchAddress(query))
      void ctx.remote
        .service('metadata')
        .search(query, { lines: whole === query ? ALL : undefined })
        .then((results) => {
          if (!stale) setFound({ query, results })
        })
    }, 150)
    return () => {
      stale = true
      clearTimeout(timer)
    }
  }, [ctx, query, version, committed, setAddress, whole])

  const shown = query.trim() === '' ? null : found
  const total = shown?.results.reduce((sum, result) => sum + result.count, 0) ?? 0
  /** ↓ and ↑ go from the box through the results and back; Enter in the box opens the first. */
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.nativeEvent.isComposing) return
    const stops = [...(list.current?.querySelectorAll<HTMLElement>('.topos-row, .topos-snippet, .topos-results-more') ?? [])]
    const at = stops.indexOf(document.activeElement as HTMLElement)
    if (event.key === 'ArrowDown') stops[Math.min(at + 1, stops.length - 1)]?.focus()
    else if (event.key === 'ArrowUp' && at > 0) stops[at - 1]!.focus()
    else if (event.key === 'ArrowUp' && at === 0) field.current?.querySelector('input')?.focus()
    else if (event.key === 'Enter' && at < 0) (stops.find((stop) => stop.matches('.topos-snippet')) ?? stops[0])?.click()
    else if (event.key === 'Enter' && stops[at]!.matches('.topos-row')) stops[at]!.click()
    else return
    event.preventDefault()
  }
  return (
    <div className="topos-search" onKeyDown={onKeyDown}>
      <PageToolbar>
        <SearchField ctx={ctx} fieldRef={field} value={query} onChange={setQuery} reveal={reveal} />
      </PageToolbar>
      {query.trim() === '' ? (
        <PageStatus status="empty" icon="search" title={t('core.search.prompt')} description={t('core.search.hint')} />
      ) : !shown ? (
        <PageStatus status="loading" />
      ) : shown.results.length === 0 ? (
        <PageStatus status="empty" title={t('core.search.none', { query: shown.query })} description={t('core.search.noneHint')} />
      ) : (
        <div ref={list} className="topos-results" role="list">
          {shown.results.map((result) => (
            <div key={result.path} className="topos-result" role="listitem" data-path={result.path}>
              <AddressRow
                address={result.path}
                tabIndex={-1}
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
              {result.count > shownIn(result) && (
                <button type="button" className="topos-results-more" onClick={() => setWhole(query)}>
                  {t('core.search.more', { count: result.count - shownIn(result) })}
                </button>
              )}
            </div>
          ))}
        </div>
      )}
      {shown && shown.results.length > 0 && (
        <PageFooter>
          <span>
            {total > 0
              ? t('core.search.count', { files: shown.results.length, count: total })
              : t('core.search.countNames', { files: shown.results.length })}
          </span>
        </PageFooter>
      )}
    </div>
  )
}
