import {
  Fragment,
  Suspense,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
} from 'react'
import type { Context } from '@topos/cordis'
import { Icon, Row, SearchField, SegmentedControl } from '@topos/ui'
import { PluginAbsent } from '../framework/PluginAbsent.tsx'
import type { PageViewProps, RevealRequest } from '../framework/views.ts'
import { LOCALES } from '../i18n.ts'
import { PageStatus } from '../layout/PageShell.tsx'
import {
  searchSettings,
  SETTINGS_GROUPS,
  settingsAddress,
  settingsAt,
  showSettings,
  type FoundSetting,
  type SettingItem,
} from '../settings.ts'
import { useObservable, useT } from '../ui/hooks.ts'

/**
 * `topos:settings/<section>`: every section any plugin registered, listed on
 * the left under a search field, the one the address names on the right. It is
 * shown in the desktop app's settings window or in a dialog, never in a tab,
 * and draws up to its own top edge.
 */
export function SettingsView({ ctx, address, target, setAddress, reveal }: PageViewProps) {
  const t = useT(ctx)
  const sections = useObservable(ctx.settings.sections)
  const asked = settingsAt(sections, target.scheme === 'topos' ? target.path : '')
  // a section loads when it is first opened: the one before stays until it is there, so that no empty page comes between
  const there = settingsAt(sections, useDeferredValue(asked.shown?.id ?? ''))
  const { page, tabs, shown } = asked.page ? there : asked
  // the page of a plugin that is switched off, or has not registered all of it yet
  const owner = shown?.component ? undefined : ctx.plugins.ownerOf(address)
  const body = useRef<HTMLDivElement>(null)
  const at = tabs.findIndex(({ id }) => id === shown?.id)
  const [entered, setEntered] = useState<{ id?: string; page?: string; at: number; from?: 'left' | 'right' }>({
    id: shown?.id,
    page: page?.id,
    at,
  })
  if (entered.id !== shown?.id) {
    const from = entered.page !== page?.id ? undefined : at > entered.at ? 'right' : 'left'
    setEntered({ id: shown?.id, page: page?.id, at, from })
  }
  useLayoutEffect(() => {
    // another section starts at its top
    if (body.current) body.current.scrollTop = 0
  }, [shown?.id])
  const sought = useSought(body, reveal, shown !== undefined && shown.id === asked.shown?.id)
  return (
    <div className="topos-settings-page">
      <SettingsNav ctx={ctx} current={asked.page?.id} />
      <div className="topos-settings-main">
        <header className="topos-settings-header" data-tabs={tabs.length > 0 || undefined}>
          {page && tabs.length === 0 && <h2 className="topos-settings-title">{page.title()}</h2>}
          {page && tabs.length > 0 && (
            <div className="topos-settings-tabs">
              <SegmentedControl
                label={page.title()}
                value={asked.page === page ? asked.shown!.id : shown!.id}
                options={tabs.map(({ id, title }) => ({ value: id, label: title() }))}
                // not a step to go back to, and the page stays as it is around its tabs
                onChange={(id) => setAddress(settingsAddress(id))}
              />
            </div>
          )}
        </header>
        <div ref={body} className="topos-settings-body" data-section={shown?.id}>
          {shown?.component ? (
            <Suspense>
              <div key={shown.id} className="topos-settings-section" data-from={entered.from}>
                <shown.component ctx={shown.ctx} sought={sought?.label} />
              </div>
            </Suspense>
          ) : owner ? (
            <PluginAbsent ctx={ctx} plugin={owner} />
          ) : (
            <PageStatus status="empty" icon="settings" title={t('core.settings.missing')} />
          )}
        </div>
      </div>
    </div>
  )
}

/** The element of a setting by its label: the setting itself before the card that may be named the same. */
function settingIn(body: HTMLElement, label: string): HTMLElement | null {
  const named = `[data-setting="${CSS.escape(label)}"]`
  return body.querySelector<HTMLElement>(`.topos-setting${named}`) ?? body.querySelector<HTMLElement>(named)
}

/** How long a section may take to load and bring in what was searched for, in milliseconds. */
const PATIENCE = 3000

/** Bring the setting that was searched for into sight and mark it for a moment, once it is on the page. */
function useSought(body: RefObject<HTMLElement | null>, reveal: RevealRequest | undefined, there: boolean): SettingItem | undefined {
  const item = reveal?.setting as SettingItem | undefined
  const done = useRef(0)
  useEffect(() => {
    if (!item || !reveal || !there || done.current === reveal.seq) return
    const container = body.current!
    const mark = (found: HTMLElement) => {
      done.current = reveal.seq
      stop()
      found.scrollIntoView({ block: 'center' })
      delete found.dataset.sought
      // started anew when the same one is asked for again
      void found.offsetWidth
      found.dataset.sought = ''
      found.addEventListener('animationend', () => delete found.dataset.sought, { once: true })
    }
    const observer = new MutationObserver(() => {
      const found = settingIn(container, item.label)
      if (found) mark(found)
    })
    const timer = setTimeout(() => {
      // it is not there as things are set: what brings it there is
      const found = item.under === undefined ? null : settingIn(container, item.under)
      if (found) mark(found)
      stop()
    }, PATIENCE)
    const stop = () => {
      observer.disconnect()
      clearTimeout(timer)
    }
    const found = settingIn(container, item.label)
    const instead = item.under === undefined ? null : settingIn(container, item.under)
    if (found ?? instead) mark((found ?? instead)!)
    else observer.observe(container, { childList: true, subtree: true })
    return stop
  }, [body, reveal, item, there])
  return item
}

/** The pages in their groups, or what the search found. */
function SettingsNav({ ctx, current }: { ctx: Context; current?: string }) {
  const t = useT(ctx)
  const sections = useObservable(ctx.settings.sections)
  const [query, setQuery] = useState('')
  const [at, setAt] = useState(0)
  const list = useRef<HTMLDivElement>(null)
  const searching = query.trim() !== ''
  const own = ctx.i18n.locale.getSnapshot()
  const found = searching
    ? searchSettings(
        sections,
        query,
        ctx.i18n.in(own),
        LOCALES.filter((locale) => locale !== own).map((locale) => ctx.i18n.in(locale)),
      )
    : []
  useLayoutEffect(() => {
    list.current?.querySelector('[data-selected]')?.scrollIntoView({ block: 'nearest' })
  }, [at, query])

  const go = ({ section, item }: FoundSetting) => showSettings(ctx, section, item)
  const type = (next: string) => {
    setQuery(next)
    setAt(0)
  }
  const onKeyDown = (event: KeyboardEvent) => {
    if (!searching || event.nativeEvent.isComposing) return
    if (event.key === 'ArrowDown') setAt(Math.min(at + 1, found.length - 1))
    else if (event.key === 'ArrowUp') setAt(Math.max(at - 1, 0))
    else if (event.key === 'Enter') {
      if (found[at]) go(found[at])
    }
    // it leaves the search first, and the settings with the next one
    else if (event.key === 'Escape') type('')
    else return
    event.preventDefault()
  }

  const pages = sections.filter(({ id }) => !id.includes('/'))
  return (
    <div className="topos-settings-side">
      <SearchField
        label={t('core.settings.search')}
        placeholder={t('core.settings.searchPlaceholder')}
        clearLabel={t('core.settings.searchClear')}
        value={query}
        autoFocus
        aria-controls="topos-settings-found"
        onChange={type}
        onKeyDown={onKeyDown}
      />
      {searching ? (
        <div ref={list} id="topos-settings-found" className="topos-settings-found" role="listbox" aria-label={t('core.settings.found')}>
          {found.map((result, i) => (
            <div
              key={`${result.section}\n${result.item ? `=${result.label}` : ''}`}
              className="topos-settings-result"
              role="option"
              aria-selected={i === at}
              data-selected={i === at || undefined}
              data-section={result.section}
              data-label={result.label}
              onClick={() => {
                setAt(i)
                go(result)
              }}
            >
              <span className="topos-settings-result-label">
                <Marked text={result.label} query={query} />
              </span>
              {result.path.length > 0 && <span className="topos-settings-result-path">{result.path.join(' › ')}</span>}
            </div>
          ))}
          {found.length === 0 && (
            <div className="topos-settings-none" role="status">
              <Icon icon="search" size={20} />
              <span>{t('core.settings.none', { query: query.trim() })}</span>
              <span className="topos-settings-none-hint">{t('core.settings.noneHint')}</span>
            </div>
          )}
        </div>
      ) : (
        <nav className="topos-settings-nav" aria-label={t('core.settings.title')}>
          {SETTINGS_GROUPS.map((group) => {
            const listed = pages.filter((page) => (page.group ?? 'plugins') === group)
            if (listed.length === 0) return null
            return (
              <Fragment key={group}>
                <h3 className="topos-settings-group">{t(`core.settings.group.${group}`)}</h3>
                {listed.map(({ id, title, icon = 'settings' }) => (
                  <Row
                    key={id}
                    title={title()}
                    leading={{ kind: 'icon', icon }}
                    current={id === current}
                    data-section={id}
                    role="link"
                    tabIndex={0}
                    aria-current={id === current ? 'page' : undefined}
                    onClick={() => showSettings(ctx, id)}
                    onKeyDown={(event) => event.key === 'Enter' && showSettings(ctx, id)}
                  />
                ))}
              </Fragment>
            )
          })}
        </nav>
      )}
    </div>
  )
}

/** `text` with the words of `query` marked. */
function Marked({ text, query }: { text: string; query: string }) {
  const words = query
    .trim()
    .split(/\s+/)
    .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  return text.split(new RegExp(`(${words.join('|')})`, 'gi')).map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : part))
}
