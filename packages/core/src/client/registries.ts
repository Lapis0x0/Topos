import { Service, type Context } from '@topos/cordis'
import type { ComponentType } from 'react'
import { callerContext, inspectRegistrations } from '../shared/index.ts'
import { Observable } from './store.ts'

declare module '@topos/cordis' {
  interface Context {
    sidebar: Sidebar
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
