import { Service, type Context } from '@topos/cordis'
import { Observable } from './store.ts'

declare module '@topos/cordis' {
  interface Context {
    plugins: PluginManager
  }
}

/** A plugin the user can switch on and off. */
export interface OptionalPlugin {
  id: string
  title: () => string
  description?: () => string
  plugin: (ctx: Context) => void
  /** Whether it is on in a vault that has never switched it. Default true. */
  enabledByDefault?: boolean
}

export interface PluginManagerConfig {
  catalog: readonly OptionalPlugin[]
}

interface PluginsConfig {
  enabled?: Record<string, boolean>
}

/**
 * The optional plugins of this build (`ctx.plugins`): loads the ones switched
 * on in the vault's `plugins` configuration and loads or unloads them when
 * the switch changes, without a reload.
 */
export class PluginManager extends Service {
  static inject = ['config']

  readonly catalog: readonly OptionalPlugin[]
  /** Ids of the plugins currently loaded. */
  readonly loaded = new Observable<ReadonlySet<string>>(new Set())
  private fibers = new Map<string, { dispose(): unknown } & PromiseLike<unknown>>()

  constructor(ctx: Context, config: PluginManagerConfig) {
    super(ctx, 'plugins')
    this.catalog = config.catalog
  }

  async *[Service.init]() {
    await this.ctx.config.ready('plugins')
    this.sync()
    yield this.ctx.config.values('plugins').subscribe(() => this.sync())
  }

  /** Whether a plugin is switched on (whether or not it has finished loading). */
  isEnabled(id: string): boolean {
    const entry = this.catalog.find((p) => p.id === id)
    if (!entry) return false
    const { enabled = {} } = this.ctx.config.get<PluginsConfig>('plugins', {})
    return enabled[id] ?? entry.enabledByDefault ?? true
  }

  /** Switch a plugin on or off for this vault. */
  async setEnabled(id: string, on: boolean): Promise<void> {
    const { enabled = {} } = this.ctx.config.get<PluginsConfig>('plugins', {})
    await this.ctx.config.update('plugins', { enabled: { ...enabled, [id]: on } })
    this.sync()
    await this.fibers.get(id)
  }

  private sync(): void {
    for (const entry of this.catalog) {
      const want = this.isEnabled(entry.id)
      const fiber = this.fibers.get(entry.id)
      if (want && !fiber) this.fibers.set(entry.id, this.ctx.use(entry.plugin))
      if (!want && fiber) {
        this.fibers.delete(entry.id)
        void fiber.dispose()
      }
    }
    this.loaded.set(new Set(this.fibers.keys()))
  }
}
