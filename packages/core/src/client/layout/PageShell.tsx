import { createContext, memo, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { Context } from '@topos/cordis'
import { EmptyState, IconButton, Row, type IconSource } from '@topos/ui'
import { bestScore, formatAddress, isToposError, parseAddress, SUBJECT_PARAM, type ParsedAddress } from '../../shared/index.ts'
import { CordisContext, useFramework, useObservable, useSelector, useT } from '../ui/hooks.ts'
import { titleOf, useDescriptor } from '../framework/AddressViews.tsx'
import { EmbedChain } from '../framework/Embed.tsx'
import { PlaceholderPage } from '../framework/Placeholder.tsx'
import { HeaderActions, usePublishedTargets } from '../framework/ActionMenu.tsx'
import { ViewBoundary } from '../framework/ViewBoundary.tsx'
import { openWithKey, VIEWS_CONFIG } from '../framework/views.ts'
import { hotkeyLabel } from '../hotkeys.ts'
import { NEW_TAB, otherMode, type PageModes } from '../workspace.ts'
import { currentAddress, type Area, type TabState } from './tree.ts'

interface Slots {
  /** The tab the page is in. */
  tab?: { ctx: Context; id: string }
  /** Absent while the page has no header, as a view docked by itself. */
  headerTitle: HTMLElement | null
  headerActions: HTMLElement | null
  toolbar: HTMLElement | null
  footer: HTMLElement | null
  setTitleShown(shown: boolean): void
  setReading(line: number): void
}

const SlotsContext = createContext<Slots>({
  headerTitle: null,
  headerActions: null,
  toolbar: null,
  footer: null,
  setTitleShown: () => {},
  setReading: () => {},
})

/**
 * A page view's toolbar: one row under the view's header, built from shared
 * controls. Render it anywhere in the view; the shell puts it in place.
 */
export function PageToolbar({ children }: { children: ReactNode }) {
  const { toolbar } = useContext(SlotsContext)
  return toolbar ? createPortal(children, toolbar) : null
}

/** A page view's footer: a read-only line of counts and status at the bottom. */
export function PageFooter({ children }: { children: ReactNode }) {
  const { footer } = useContext(SlotsContext)
  return footer ? createPortal(children, footer) : null
}

/**
 * For a page view with a bar of its own, such as a chat: the two places in the
 * page's header it can put it, with a portal. What is in `title` takes the
 * place of the breadcrumb; `actions` come before the header's own. Null while
 * the page has no header: the view then draws the bar itself.
 */
export function usePageHeader(): { title: HTMLElement; actions: HTMLElement } | null {
  const { headerTitle, headerActions } = useContext(SlotsContext)
  return useMemo(() => (headerTitle && headerActions ? { title: headerTitle, actions: headerActions } : null), [headerTitle, headerActions])
}

/**
 * For a page view that draws its own title: whether the title is in sight.
 * While it is, the header's breadcrumb leaves it out instead of saying it twice.
 */
export function usePageTitleShown(shown: boolean): void {
  const { setTitleShown } = useContext(SlotsContext)
  useEffect(() => {
    setTitleShown(shown)
    return () => setTitleShown(false)
  }, [setTitleShown, shown])
}

/** For a page view of text: reports the 0-based line at the top of what is being read, for outlines to mark. */
export function useReportReading(): (line: number) => void {
  return useContext(SlotsContext).setReading
}

/**
 * For a page view with several ways to show its page, such as editing and
 * reading: which one it is in. The framework draws the button for the other
 * main one in the header and the choice in the status bar. The mode belongs to
 * the tab and stays as it goes from page to page; `saved` is what the view
 * kept in its state, for after a restart.
 */
export function usePageMode(offer: PageModes, saved?: string): string {
  const { tab } = useContext(SlotsContext)
  const framework = useFramework()
  const ctx = tab?.ctx ?? framework
  const start = saved !== undefined && offer.choices.some((choice) => choice.id === saved) ? saved : offer.main[0]
  const mode = useSelector(ctx.workspace.modes, (modes) => (tab ? modes.get(tab.id)?.current : undefined)) ?? start
  const first = useRef(start)
  const id = tab?.id
  useEffect(() => {
    if (id === undefined) return
    ctx.workspace.offerModes(id, offer, first.current)
    return () => {
      // a closed tab is forgotten already
      if (ctx.workspace.modes.getSnapshot().has(id)) ctx.workspace.offerModes(id, undefined, first.current)
    }
  }, [ctx, id, offer])
  return mode
}

/** The header's button for the other main mode of a page that has modes. */
function ModeButton({ ctx, tab }: { ctx: Context; tab: string }) {
  const now = useSelector(ctx.workspace.modes, (modes) => modes.get(tab))
  if (!now?.offer) return null
  const other = otherMode(now.offer, now.current)
  const action = ctx.actions.get('page.mode')
  const hotkey = action && ctx.actions.hotkeyOf(action)
  return (
    <IconButton
      icon={other.icon}
      size="sm"
      label={other.label}
      hint={hotkey ? hotkeyLabel(hotkey) : undefined}
      data-mode={other.id}
      onClick={() => ctx.workspace.toggleMode(tab)}
    />
  )
}

export interface PageStatusProps {
  status: 'empty' | 'loading' | 'error'
  /** Not needed while loading. */
  title?: string
  description?: string
  icon?: IconSource
  /** At most one way out, such as retrying. */
  action?: { label: string; run: () => void }
}

/**
 * What a page view shows instead of its content while it has none: empty,
 * loading or failed. The view says which and with what words; the framework
 * draws it, so every view's empty and error states look alike.
 */
export function PageStatus({ status, title = '', description, icon, action }: PageStatusProps) {
  if (status === 'loading') {
    return (
      <div className="topos-page-status" data-status="loading" aria-busy="true">
        {[0, 1, 2].map((i) => (
          <Row key={i} title="" loading />
        ))}
      </div>
    )
  }
  return (
    <div className="topos-page-status" data-status={status}>
      <EmptyState
        icon={icon ?? (status === 'error' ? 'warning' : undefined)}
        title={title}
        description={description}
        action={action}
        tone={status === 'error' ? 'danger' : 'neutral'}
      />
    </div>
  )
}

/** The address a tab's view shows: its own, or for a following tab, its own about the current file. */
export function useShownAddress(ctx: Context, tab: TabState) {
  useObservable(ctx.addresses.providers)
  let target: ParsedAddress | undefined
  try {
    target = parseAddress(tab.address)
  } catch (error) {
    if (!isToposError(error, 'INVALID_ADDRESS')) throw error
  }
  const subjects = target === undefined ? undefined : ctx.addresses.subjectOf(target)
  const takesSubject = subjects !== undefined
  const following = takesSubject && target?.scheme === 'topos' && !(SUBJECT_PARAM in target.params)
  // only a following tab re-renders when the current tab changes
  const current = useSelector(ctx.workspace.layout, (layout) => (following ? currentAddress(layout) : undefined))
  if (!following || target?.scheme !== 'topos') return { target, takesSubject, following: false, shown: tab.address } as const
  // follow the current tab only when this kind of address can be about it
  const subject = current !== undefined && bestScore(subjects!, parseAddress(current)) > 0 ? current : undefined
  const shown = subject === undefined ? undefined : formatAddress({ ...target, params: { ...target.params, [SUBJECT_PARAM]: subject } })
  return { target, takesSubject, following: true, shown, current } as const
}

export interface PageShellProps {
  ctx: Context
  tab: TabState
  /** Where the page is: the stage, a dock, or the dialog above the window. */
  area: Area | 'modal'
  /** Whether the tab is the one shown in its stack. A tab is mounted the first time it is shown, and stays mounted. */
  active: boolean
  /** Buttons at the far end of the header, such as a dialog's close button. */
  headerEnd?: ReactNode
}

/**
 * The frame around every page: a header the framework draws (back and
 * forward, follow or pin, the address as a breadcrumb), the view's toolbar,
 * its body, and its footer. A view does not know which leaf of the layout it
 * is in; it only sees how wide it is.
 */
export const PageShell = memo(function PageShell({ ctx, tab, area, active, headerEnd }: PageShellProps) {
  const t = useT(ctx)
  useObservable(ctx.views.definitions)
  const settings = useObservable(ctx.config.values(VIEWS_CONFIG)) as { openWith?: Record<string, string> }
  const reveal = useSelector(ctx.workspace.reveals, (reveals) => reveals.get(tab.id))
  const onStateChange = useCallback((state: unknown) => ctx.workspace.setViewState(tab.id, state), [ctx, tab.id])
  const setAddress = useCallback((address: string) => ctx.workspace.replaceAddress(tab.id, address), [ctx, tab.id])
  const [headerTitle, setHeaderTitle] = useState<HTMLElement | null>(null)
  const [headerActions, setHeaderActions] = useState<HTMLElement | null>(null)
  const [toolbar, setToolbar] = useState<HTMLElement | null>(null)
  const [footer, setFooter] = useState<HTMLElement | null>(null)
  const [titleShown, setTitleShown] = useState(false)
  const setReading = useCallback((line: number) => ctx.workspace.setReading(tab.id, line), [ctx, tab.id])
  const slots = useMemo(
    () => ({ tab: { ctx, id: tab.id }, headerTitle, headerActions, toolbar, footer, setTitleShown, setReading }),
    [ctx, tab.id, headerTitle, headerActions, toolbar, footer, setReading],
  )
  const { target, takesSubject, following, shown, current } = useShownAddress(ctx, tab)
  const shownTarget = shown === undefined ? undefined : parseAddress(shown)
  const view = shownTarget && ctx.views.resolve(shownTarget, 'page', settings.openWith?.[openWithKey(shownTarget)])

  let body: ReactNode
  if (shown === undefined) {
    body = (
      <PageStatus
        status="empty"
        icon="follow"
        title={t(current === undefined || current === NEW_TAB ? 'core.follow.none' : 'core.follow.notFile')}
        description={current === undefined || current === NEW_TAB ? t('core.follow.hint') : undefined}
      />
    )
  } else if (view?.scale === 'page' && shownTarget) {
    body = (
      <ViewBoundary
        key={`${view.id}:${tab.visit}`}
        fallback={(error) => <PageStatus status="error" title={t('core.view.crashed', { message: error.message })} />}
      >
        <CordisContext.Provider value={view.ctx}>
          <view.component
            ctx={view.ctx}
            address={shown}
            target={shownTarget}
            path={shownTarget.scheme === 'path' ? shownTarget.path : ''}
            state={ctx.workspace.viewState(tab.id)}
            onStateChange={onStateChange}
            setAddress={setAddress}
            active={active}
            reveal={reveal}
          />
        </CordisContext.Provider>
      </ViewBoundary>
    )
  } else {
    body = <PlaceholderPage key={tab.visit} address={shown} />
  }

  // a dock's tab already names the vault's files, a search or a view that follows; anything else says what it is about
  const docked = area !== 'stage' && area !== 'modal'
  const bare = view?.scale === 'page' && view.header === false
  const named = tab.address === '/' || (target?.scheme === 'topos' && !(SUBJECT_PARAM in target.params))
  // on the stage, the parts of a page slide by themselves while its sheet stretches, so text keeps its shape
  const flip = (part: string, by?: 'center' | 'end') =>
    area === 'stage' ? { 'data-flip': `${part}-${tab.id}`, 'data-flip-by': by, 'data-flip-from': 'none' } : undefined
  const focus = () => ctx.workspace.activate(tab.id)
  const pane = useRef<HTMLElement>(null)
  // actions pressed inside the page act on what it shows
  usePublishedTargets(pane, () => (shown === undefined ? [] : [shown]), 2)
  return (
    <section
      ref={pane}
      className="topos-pane"
      data-tab={tab.id}
      data-address={tab.address}
      data-shown={shown}
      data-view-address={shown}
      data-view={view?.id}
      data-area={area}
      hidden={!active}
      onPointerDownCapture={focus}
      onFocusCapture={focus}
    >
      {!bare && !(docked && named) && (
        <header className="topos-pane-header">
          {(area === 'stage' || area === 'modal') && (
            <>
              <IconButton
                icon="back"
                size="sm"
                label={t('core.pane.back')}
                disabled={tab.back.length === 0}
                onClick={() => ctx.workspace.back(tab.id)}
              />
              <IconButton
                icon="forward"
                size="sm"
                label={t('core.pane.forward')}
                disabled={tab.forward.length === 0}
                onClick={() => ctx.workspace.forward(tab.id)}
              />
            </>
          )}
          {takesSubject && <FollowButton ctx={ctx} tab={tab} following={following} />}
          <div ref={setHeaderTitle} className="topos-pane-header-title" />
          <Breadcrumb ctx={ctx} address={tab.address} target={target} following={following} titleShown={titleShown} />
          <div ref={setHeaderActions} className="topos-pane-header-actions" />
          {shown !== undefined && (
            <span {...flip('actions')}>
              <HeaderActions ctx={ctx} address={shown} before={<ModeButton ctx={ctx} tab={tab.id} />} />
            </span>
          )}
          {headerEnd}
        </header>
      )}
      <div ref={setToolbar} className="topos-pane-toolbar" />
      <div className="topos-pane-body" {...flip('body', 'center')}>
        <SlotsContext.Provider value={slots}>
          <EmbedChain chain={shown === undefined ? [] : [shown]}>{body}</EmbedChain>
        </SlotsContext.Provider>
      </div>
      {/* last: a dialog puts the focus on the first thing in it */}
      {bare && <div className="topos-pane-corner">{headerEnd}</div>}
      <div ref={setFooter} className="topos-pane-footer" {...flip('footer', 'end')} />
    </section>
  )
})

/** Whether a view follows the current note or stays on one; pressing it changes that. */
function FollowButton({ ctx, tab, following }: { ctx: Context; tab: TabState; following: boolean }) {
  const t = useT(ctx)
  return (
    <IconButton
      icon={following ? 'follow' : 'pin'}
      size="sm"
      label={following ? t('core.pane.following') : t('core.pane.pinned')}
      pressed={!following}
      onClick={() => (following ? ctx.workspace.pin(tab.id) : ctx.workspace.unpin(tab.id))}
    />
  )
}

/** The follow button of a docked tab whose page has no header to hold it: nothing unless the tab follows. */
export function DockFollowButton({ ctx, tab }: { ctx: Context; tab: TabState }) {
  const { following } = useShownAddress(ctx, tab)
  return following ? <FollowButton ctx={ctx} tab={tab} following /> : null
}

/** Where the address is, then what it is: `认知科学 / 间隔重复`, `当前笔记 › 反向链接`, `间隔重复 › 反向链接`. */
function Breadcrumb({
  ctx,
  address,
  target,
  following,
  titleShown,
}: {
  ctx: Context
  address: string
  target?: ParsedAddress
  following: boolean
  titleShown: boolean
}) {
  const t = useT(ctx)
  const own = useDescriptor(ctx, address)
  const subject = target?.scheme === 'topos' ? target.params[SUBJECT_PARAM] : undefined
  const location = own.status === 'ready' ? own.descriptor.location : undefined
  const before = useDescriptor(ctx, subject ?? location)
  let lead: string | undefined
  let separator = '/'
  if (following) {
    lead = t('core.pane.currentNote')
    separator = '›'
  } else if (subject !== undefined) {
    lead = titleOf(before, subject)
    separator = '›'
  } else if (location !== undefined && before.status === 'ready') {
    const folder = parseAddress(location)
    // every folder on the way; the first ones give way when there is no room
    lead = folder.scheme === 'path' && folder.path ? folder.path.split('/').join(' / ') : before.descriptor.title
  }
  return (
    <div className="topos-pane-breadcrumb" data-title-shown={titleShown || undefined}>
      {lead !== undefined && (
        <>
          <span
            className="topos-pane-crumb"
            data-lead
            title={lead}
            onContextMenu={(event) => {
              if (following || subject !== undefined || location === undefined) return
              event.preventDefault()
              ctx.actions.showMenu([location], event)
            }}
          >
            <bdi>{lead}</bdi>
          </span>
          <span className="topos-pane-crumb-separator" aria-hidden="true">
            {separator}
          </span>
        </>
      )}
      <span className="topos-pane-crumb" data-own>
        {titleOf(own, address)}
      </span>
    </div>
  )
}
