import { Service, type Context, type Fiber } from '@topos/cordis'
import { createElement, type ComponentType } from 'react'
import { createRoot } from 'react-dom/client'
import {
  bestScore,
  callerContext,
  extname,
  inspectRegistrations,
  parseAddress,
  type AddressPattern,
  type ParsedAddress,
} from '../../shared/index.ts'
import { Observable } from '../store.ts'
import { DetachedEmbed, type EmbedProps } from './Embed.tsx'

declare module '@topos/cordis' {
  interface Context {
    views: Views
  }
}

/**
 * The four sizes an address is shown in. The framework draws `reference` (a
 * link in running text) and `row` (a line in a list) from the address's
 * descriptor; plugins write views for `card` (a box inside something else)
 * and `page` (a tab of its own).
 */
export type Scale = 'reference' | 'row' | 'card' | 'page'

/** The sizes another view can embed an address at; pages are never embedded. */
export type EmbedScale = Exclude<Scale, 'page'>

interface ViewPropsBase {
  ctx: Context
  /** The address shown, normalized. It changes when the file is renamed. */
  address: string
  target: ParsedAddress
  /** For a file, folder, heading or block: the vault path it is in. `''` for `topos:` addresses. */
  path: string
}

/**
 * Props of a page view, the content of a tab.
 *
 * What a page shows lives in two places. The **address** holds what can be
 * shared, written as a link and is worth a step in back and forward: which
 * note, which search query, which settings section. The **state** holds the
 * rest, what puts this one view back as it was: scroll position, selection,
 * folded sections, display options. A view changes its address with
 * `setAddress` and its state with `onStateChange`.
 */
export interface PageViewProps<S = unknown> extends ViewPropsBase {
  /**
   * The state saved for this visit of the tab (see `onStateChange`), or
   * undefined on the first one. Read it when the view starts: it is where the
   * view began, not kept in step with what the view saves later.
   */
  state: S | undefined
  /**
   * Save the view's state: anything JSON-serializable that is needed to put
   * the view back exactly as it was. The workspace persists it, keeps it with
   * the tab's history, and hands it back after a restart.
   */
  onStateChange(state: S): void
  /**
   * Show a different address in place: no step in the tab's history, and the
   * view stays (it receives the new address). For what belongs in the address
   * but changes as the person works, such as a search query.
   */
  setAddress(address: string): void
  /** Whether the view is the one in front. Hidden views stay mounted. */
  active: boolean
  /** A request to show something, such as a line or the search box. A new request has a new `seq`. */
  reveal?: RevealRequest
}

/**
 * Props of a card view: the body of a card, framed by the framework or, for a
 * host that draws its own frames (a whiteboard), bare. A card view may be
 * interactive; when `editable`, it lets the person change the content in
 * place, the same content its page view edits.
 */
export interface CardViewProps extends ViewPropsBase {
  /** The host lets the person edit the content in the card. Default false: show it. */
  editable: boolean
}

/**
 * What a page is asked to show once, when it opens or later: a place in it,
 * or a part of it to focus. Each view reads the keys it knows and ignores the
 * rest. Text views read `line` (0-based), and `title` to name a new note;
 * and `focus` for the caret to be in the text; search reads `focus` for its box. Positions
 * that move as a file is edited go here, never into the address.
 */
export interface Location {
  /** 0-based line, for views of text. */
  line?: number
  /** Put the focus where one goes on: the text of a note, the box of a search. */
  focus?: boolean
  /** Put the focus on the title, for views whose title is the file's name. */
  title?: boolean
  [key: string]: unknown
}

export type RevealRequest = Location & { seq: number }

interface ViewDefinitionBase {
  /** Stable identity, e.g. `markdown.page`. */
  id: string
  /** The view's name, for choosing how to open something (pass an i18n lookup). */
  title: () => string
  /** The addresses it can show. */
  patterns: readonly AddressPattern[]
  /** A view that shows anything matching, but less well than a dedicated one: used only when no other view matches. */
  fallback?: boolean
}

export interface PageViewDefinition<S = unknown> extends ViewDefinitionBase {
  scale: 'page'
  /** Whether the framework draws the page's header. False for a page that is never a tab and has a top edge of its own. Default true. */
  header?: boolean
  component: ComponentType<PageViewProps<S>>
}

export interface CardViewDefinition extends ViewDefinitionBase {
  scale: 'card'
  component: ComponentType<CardViewProps>
}

export type ViewDefinition<S = unknown> = PageViewDefinition<S> | CardViewDefinition

/** A registered view, with the context of the plugin that registered it, which the view renders in. */
export type RegisteredView = (PageViewDefinition | CardViewDefinition) & { ctx: Context }

/**
 * The view registry (`ctx.views`): which views can show which addresses, at
 * card and page size.
 *
 * Several views may claim the same address. A dedicated view beats a
 * fallback; among dedicated views the narrower pattern wins (`.md` files
 * over any file), and among equals the latest registered. The person's own
 * choice of how to open a kind of address overrides all of this (see
 * `openWithKey`). With no view at all, the framework shows a placeholder.
 */
export class Views extends Service {
  readonly definitions = new Observable<readonly RegisteredView[]>([])
  /** Each client shell's context, by the element it renders into. */
  private shells = new Map<Element, Context>()

  constructor(ctx: Context) {
    super(ctx, 'views')
  }

  [inspectRegistrations]() {
    return this.definitions.getSnapshot().map((definition) => definition.id)
  }

  /** Register a view. Returns a disposer; unloading the caller also removes it. */
  register<S>(definition: ViewDefinition<S>): () => void {
    if (this.definitions.getSnapshot().some((other) => other.id === definition.id)) {
      throw new Error(`a view "${definition.id}" is already registered`)
    }
    const entry = { ...definition, ctx: callerContext(this.ctx) } as RegisteredView
    return this.ctx.effect(() => {
      this.definitions.set([...this.definitions.getSnapshot(), entry])
      return () => this.definitions.set(this.definitions.getSnapshot().filter((other) => other !== entry))
    }, `views.register(${definition.id})`) as () => void
  }

  /**
   * Take away the views registered under `fiber`, whose plugin is about to be
   * unloaded: their pages close while everything they save with still works.
   */
  withdraw(fiber: Fiber): void {
    const under = (from: Fiber): boolean => from === fiber || (from.parent.fiber !== from && under(from.parent.fiber))
    this.definitions.set(this.definitions.getSnapshot().filter((view) => !under(view.ctx.fiber)))
  }

  /**
   * Record a client shell: the element it renders into and its context, which
   * has every core service. Embeds mounted outside React find their shell by
   * the element they are in. The returned function forgets it.
   */
  attachShell(container: Element, shell: Context): () => void {
    this.shells.set(container, shell)
    return () => {
      if (this.shells.get(container) === shell) this.shells.delete(container)
    }
  }

  /**
   * Render an embed into `el`, an element owned by code outside React such
   * as statically rendered Markdown. `chain` is the embed chain `el` sits in
   * (see `useEmbedChain`). Returns a cleanup that removes it.
   */
  embed(el: HTMLElement, props: EmbedProps & { chain: readonly string[] }): () => void {
    // an element taken out of the page before its embed was ready shows nothing
    if (!el.isConnected) return () => {}
    const shell = [...this.shells].find(([container]) => container.contains(el))?.[1]
    if (!shell) throw new Error('views.embed() needs an element inside a client shell')
    const root = createRoot(el)
    root.render(createElement(DetachedEmbed, { ...props, shell }))
    // The caller may be cleaning up inside a React commit (a card view's effect), where unmounting another root is not allowed.
    return () => queueMicrotask(() => root.unmount())
  }

  /** Every view that can show `address` at `scale`, best first. */
  candidates(address: string | ParsedAddress, scale: 'card' | 'page'): RegisteredView[] {
    const target = typeof address === 'string' ? parseAddress(address) : address
    const ranked: { view: RegisteredView; rank: number; order: number }[] = []
    this.definitions.getSnapshot().forEach((view, order) => {
      if (view.scale !== scale) return
      const score = bestScore(view.patterns, target)
      if (score > 0) ranked.push({ view, rank: (view.fallback ? 0 : 10) + score, order })
    })
    return ranked.sort((a, b) => b.rank - a.rank || b.order - a.order).map((entry) => entry.view)
  }

  /** The view for `address` at `scale`: `preferred` when it can show it, else the best candidate. */
  resolve(address: string | ParsedAddress, scale: 'card' | 'page', preferred?: string): RegisteredView | undefined {
    const candidates = this.candidates(address, scale)
    return candidates.find((view) => view.id === preferred) ?? candidates[0]
  }
}

/**
 * The kind of address a choice of view is remembered for: files by extension
 * (`file:md`), folders together (`folder`), `topos:` addresses by type
 * (`topos:search`). Choosing how to open one PDF opens every PDF that way.
 */
export function openWithKey(address: ParsedAddress): string {
  if (address.scheme === 'topos') return `topos:${address.type}`
  return address.folder ? 'folder' : `file:${extname(address.path)}`
}

/** The vault configuration namespace holding the person's choices: `{ openWith: { [openWithKey]: viewId } }`. */
export const VIEWS_CONFIG = 'views'
