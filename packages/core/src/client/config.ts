import { Service, type Context } from '@topos/cordis'
import type { ComponentType } from 'react'
import { callerContext, inspectRegistrations, isToposError } from '../shared/index.ts'
import { Observable } from './store.ts'

declare module '@topos/cordis' {
  interface Context {
    config: Config
    settings: Settings
  }
}

type Values = Readonly<Record<string, unknown>>

interface Space {
  values: Observable<Values>
  loaded: Promise<void>
  /** Counts the updates made here: a file read before one of them is out of date. */
  updates: number
  /** Updates not written yet. */
  pending: number
  /** The last write, for the next to follow. */
  writing: Promise<void>
}

/**
 * Vault-level configuration (`ctx.config`): one JSON file per namespace in
 * `.topos/config/`, so settings travel with the vault and every client of
 * the vault sees the same values. A change written by another client arrives
 * through `fs/changed` and updates the namespace in place.
 */
export class Config extends Service {
  static inject = ['fs']

  private spaces = new Map<string, Space>()

  constructor(ctx: Context) {
    super(ctx, 'config')
    ctx.on('fs/changed', (changes) => {
      for (const change of changes) {
        const match = /^\.topos\/config\/(.+)\.json$/.exec(change.path)
        if (match && this.spaces.has(match[1]!)) void this.load(match[1]!)
      }
    })
  }

  /** The file a namespace lives in. */
  static pathOf(namespace: string): string {
    return `.topos/config/${namespace}.json`
  }

  /** The namespace's values, observable. Loads it on first use. */
  values(namespace: string): Observable<Values> {
    return this.space(namespace).values
  }

  /** Wait until the namespace has been read. */
  ready(namespace: string): Promise<void> {
    return this.space(namespace).loaded
  }

  /** The namespace's values over `defaults`. */
  get<T extends object>(namespace: string, defaults: T): T {
    return { ...defaults, ...(this.values(namespace).getSnapshot() as Partial<T>) }
  }

  /** Merge `patch` into the namespace and write it. */
  async update(namespace: string, patch: Values): Promise<void> {
    const space = this.space(namespace)
    await space.loaded
    const next = { ...space.values.getSnapshot(), ...patch }
    space.updates++
    space.pending++
    space.values.set(next)
    const write = space.writing.then(() =>
      this.ctx.fs.write(Config.pathOf(namespace), new TextEncoder().encode(JSON.stringify(next, null, 2) + '\n')),
    )
    space.writing = write.then(
      () => {},
      () => {},
    )
    try {
      await write
    } finally {
      space.pending--
    }
  }

  private space(namespace: string): Space {
    let space = this.spaces.get(namespace)
    if (!space) {
      space = { values: new Observable<Values>({}), loaded: Promise.resolve(), updates: 0, pending: 0, writing: Promise.resolve() }
      this.spaces.set(namespace, space)
      space.loaded = this.load(namespace)
    }
    return space
  }

  private async load(namespace: string): Promise<void> {
    const space = this.spaces.get(namespace)!
    const { updates } = space
    try {
      const parsed: unknown = JSON.parse(new TextDecoder().decode(await this.ctx.fs.read(Config.pathOf(namespace))))
      // the file as it was before an update made here: that update is what counts
      if (space.pending > 0 || space.updates !== updates) return
      if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) space.values.set(parsed as Values)
    } catch (error) {
      if (!isToposError(error, 'NOT_FOUND')) this.ctx.logger('config').warn('ignored unreadable %s: %s', Config.pathOf(namespace), error)
    }
  }
}

export interface SettingsSection {
  /** `<page>`, or `<page>/<tab>` for a tab of a page any plugin registered. */
  id: string
  title: () => string
  /** Left out by a page that is only its tabs. Give one from `lazy`, so that the app starts without it. */
  component?: ComponentType<{ ctx: Context }>
  /** Lower comes first, among the pages or among the tabs of its page. Default 0. */
  order?: number
}

export interface RegisteredSection extends SettingsSection {
  ctx: Context
}

/** What a settings address leads to: its page, the tabs of that page, and the one of them that is shown. */
export function settingsAt(sections: readonly RegisteredSection[], path: string) {
  const pages = sections.filter(({ id }) => !id.includes('/'))
  const pageId = path.split('/')[0] || pages[0]?.id
  const page = pages.find(({ id }) => id === pageId)
  const tabs = page ? sections.filter(({ id }) => id.startsWith(`${page.id}/`)) : []
  return { pages, page, tabs, shown: tabs.find(({ id }) => id === path) ?? tabs[0] ?? page }
}

/** The sections of the settings dialog (`ctx.settings`), registered by any plugin. */
export class Settings extends Service {
  readonly sections = new Observable<readonly RegisteredSection[]>([])

  constructor(ctx: Context) {
    super(ctx, 'settings')
  }

  [inspectRegistrations]() {
    return this.sections.getSnapshot().map((s) => s.id)
  }

  /** Add a section. Returns a disposer; unloading the caller also removes it. */
  register(section: SettingsSection): () => void {
    const entry: RegisteredSection = { ...section, ctx: callerContext(this.ctx) }
    return this.ctx.effect(() => {
      const sorted = [...this.sections.getSnapshot(), entry].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
      this.sections.set(sorted)
      return () => this.sections.set(this.sections.getSnapshot().filter((s) => s !== entry))
    }, `settings.register(${section.id})`) as () => void
  }
}
