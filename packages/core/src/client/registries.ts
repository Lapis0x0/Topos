import { Service, type Context } from '@topos/cordis'
import type { ComponentType } from 'react'
import { callerContext, extname, inspectRegistrations } from '../shared/index.ts'
import { Observable } from './store.ts'

declare module '@topos/cordis' {
  interface Context {
    views: ViewRegistry
    sidebar: Sidebar
  }
}

/**
 * How a file is shown. `page` fills a tab; `card` sits on a whiteboard. The
 * same file can have a view for each mode, from different plugins.
 */
export type DisplayMode = 'page' | 'card'

/** Props every view receives. */
export interface ViewProps<S = unknown> {
  ctx: Context
  /** The vault path of the file shown. It changes when the file is renamed. */
  path: string
  /** The state this view saved last time (see `onStateChange`), or undefined on first open. */
  state: S | undefined
  /**
   * Save the view's state: anything JSON-serializable that is needed to put
   * the view back exactly as it was (selection, scroll position, display
   * options). The workspace persists it and hands it back after a restart.
   */
  onStateChange(state: S): void
  /** Whether the view is the one in front. Hidden views stay mounted. */
  active: boolean
  /** The place to show, when the tab was opened at one (a search result, a link to a heading). A new request has a new `seq`. */
  reveal?: RevealRequest
}

/** A place in a file to scroll to and select. */
export interface Location {
  /** 0-based line. */
  line: number
}

export interface RevealRequest extends Location {
  seq: number
}

/** A registered view: its definition plus the context of the plugin that registered it, which the view renders in. */
export interface RegisteredView extends ViewDefinition {
  ctx: Context
}

export interface ViewDefinition<S = unknown> {
  /** Stable identity, e.g. `markdown.page`. */
  id: string
  /** Lower-case extensions without the dot (`['md']`), or `'*'` for a fallback view of any file. */
  extensions: readonly string[] | '*'
  mode: DisplayMode
  component: ComponentType<ViewProps<S>>
  /** Among views for the same extension and mode, the highest priority is used. Default 0. */
  priority?: number
}

/**
 * The keyed view registry (`ctx.views`): views are registered by extension
 * and display mode, by any plugin, for any file type. Core has no built-in
 * views; even the fallback for unknown files is registered here.
 */
export class ViewRegistry extends Service {
  readonly definitions = new Observable<readonly RegisteredView[]>([])

  constructor(ctx: Context) {
    super(ctx, 'views')
  }

  [inspectRegistrations]() {
    return this.definitions.getSnapshot().map((d) => d.id)
  }

  /** Register a view. Returns a disposer; unloading the caller also removes it. */
  register<S>(definition: ViewDefinition<S>): () => void {
    const entry: RegisteredView = { ...(definition as ViewDefinition), ctx: callerContext(this.ctx) }
    return this.ctx.effect(() => {
      this.definitions.set([...this.definitions.getSnapshot(), entry])
      return () => this.definitions.set(this.definitions.getSnapshot().filter((d) => d !== entry))
    }, `views.register(${definition.id})`) as () => void
  }

  /**
   * The view for `path` in `mode`: the highest-priority view registered for its
   * extension, else the highest-priority fallback (`'*'`); among equals, the
   * latest registered. Undefined when there is none.
   */
  resolve(path: string, mode: DisplayMode): RegisteredView | undefined {
    const ext = extname(path)
    const pick = (match: (d: RegisteredView) => boolean) => {
      let best: RegisteredView | undefined
      for (const d of this.definitions.getSnapshot()) {
        if (d.mode !== mode || !match(d)) continue
        if (!best || (d.priority ?? 0) >= (best.priority ?? 0)) best = d
      }
      return best
    }
    return pick((d) => d.extensions !== '*' && d.extensions.includes(ext)) ?? pick((d) => d.extensions === '*')
  }
}

/** A registered panel, with the context of the plugin that registered it. */
export interface RegisteredPanel extends SidebarPanel {
  ctx: Context
}

export interface SidebarPanel {
  id: string
  /** The panel's title, resolved when shown (pass an i18n lookup). */
  title: () => string
  component: ComponentType<{ ctx: Context }>
  /** Lower comes first. Default 0. */
  order?: number
}

/** The sidebar's panel list (`ctx.sidebar`). */
export class Sidebar extends Service {
  readonly panels = new Observable<readonly RegisteredPanel[]>([])
  /** The panel shown; undefined shows the first. */
  readonly active = new Observable<string | undefined>(undefined)

  /** Show a panel (the search command shows the search panel, for example). */
  show(id: string): void {
    this.active.set(id)
  }

  constructor(ctx: Context) {
    super(ctx, 'sidebar')
  }

  [inspectRegistrations]() {
    return this.panels.getSnapshot().map((p) => p.id)
  }

  /** Add a panel. Returns a disposer; unloading the caller also removes it. */
  register(panel: SidebarPanel): () => void {
    const entry: RegisteredPanel = { ...panel, ctx: callerContext(this.ctx) }
    return this.ctx.effect(() => {
      const sort = (list: RegisteredPanel[]) => list.sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
      this.panels.set(sort([...this.panels.getSnapshot(), entry]))
      return () => this.panels.set(this.panels.getSnapshot().filter((p) => p !== entry))
    }, `sidebar.register(${panel.id})`) as () => void
  }
}
