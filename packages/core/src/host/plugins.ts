import { Service, type Context } from '@topos/cordis'
import { isPluginEnabled, isToposError, PLUGINS_CONFIG, type PluginSwitch } from '../shared/index.ts'

declare module '@topos/cordis' {
  interface Context {
    hostPlugins: HostPlugins
  }

  interface Events {
    /**
     * A client calls a service nothing exposes. Whoever is about to expose it
     * settles once that is done.
     * @mode parallel
     */
    'rpc/missing'(service: string): Promise<void>
  }
}

type Plugin = (ctx: Context) => void

/** The host's side of a plugin the person can switch off. */
export interface HostPlugin extends PluginSwitch {
  /** The remote services it exposes. A client that is ahead of the host waits for them. */
  services: readonly string[]
  /** Brings in its code, which a plugin that is off leaves on the disk. */
  load(): Promise<Plugin>
}

export interface HostPluginsConfig {
  catalog: readonly HostPlugin[]
}

const FILE = `.topos/config/${PLUGINS_CONFIG}.json`

/** How long a call waits for the plugin that answers it, in milliseconds. */
const PATIENCE = 10_000

/**
 * The host's side of the plugin switches (`ctx.hostPlugins`). It reads the
 * same file as the clients' `ctx.plugins` and follows it: what is switched
 * off is unloaded with everything it runs, and loaded again when it is back.
 */
export class HostPlugins extends Service {
  static inject = ['fs', 'rpc']

  private values: unknown = {}
  private reading: Promise<void> = Promise.resolve()
  private fibers = new Map<string, { dispose(): Promise<void> }>()
  /** The plugins being loaded or unloaded. */
  private working = new Map<string, Promise<void>>()
  /** Those whose code could not be brought in, until the switches change again. */
  private failed = new Set<string>()
  private stopped = false

  constructor(
    ctx: Context,
    private readonly config: HostPluginsConfig,
  ) {
    super(ctx, 'hostPlugins')
  }

  *[Service.init]() {
    this.ctx.on('fs/changed', (changes) => {
      if (changes.some(({ path, oldPath }) => path === FILE || oldPath === FILE)) this.follow()
    })
    this.ctx.on('rpc/missing', (service) => this.ready(service))
    this.follow()
    yield async () => {
      this.stopped = true
      await Promise.all(this.working.values())
    }
  }

  /** The plugins that are loaded. */
  loaded(): string[] {
    return [...this.fibers.keys()]
  }

  /** Wait until what the file says is how things are. */
  async settled(): Promise<void> {
    await this.reading
    await Promise.all(this.working.values())
  }

  private async ready(service: string): Promise<void> {
    const entry = this.config.catalog.find(({ services }) => services.includes(service))
    if (!entry) return
    await this.settled()
    if (this.fibers.has(entry.id)) await this.ctx.rpc.whenExposed(service, PATIENCE)
  }

  private follow(): void {
    // one after the other: the last reading is of the file as it is last
    this.reading = this.reading.then(async () => {
      try {
        this.values = JSON.parse(new TextDecoder().decode(await this.ctx.fs.read(FILE)))
      } catch (error) {
        if (!isToposError(error, 'NOT_FOUND')) {
          this.ctx.logger('plugins').warn('ignored unreadable %s: %s', FILE, error)
          return
        }
        this.values = {}
      }
      this.failed.clear()
      for (const entry of this.config.catalog) this.settle(entry)
    })
  }

  private settle(entry: HostPlugin): void {
    const { id } = entry
    // one at a time, which looks again before it ends
    if (this.working.has(id)) return
    const work = this.work(entry)
      .catch((error: unknown) => {
        this.failed.add(id)
        this.ctx.logger('plugins').error(error)
      })
      .finally(() => {
        this.working.delete(id)
        // switched just as the last look was over
        if (!this.isSettled(entry)) this.settle(entry)
      })
    this.working.set(id, work)
  }

  private isSettled(entry: HostPlugin): boolean {
    return this.stopped || this.failed.has(entry.id) || isPluginEnabled(this.values, entry) === this.fibers.has(entry.id)
  }

  private async work(entry: HostPlugin): Promise<void> {
    const { id } = entry
    while (!this.isSettled(entry)) {
      const fiber = this.fibers.get(id)
      if (fiber) {
        this.fibers.delete(id)
        await fiber.dispose()
        continue
      }
      const plugin = await entry.load()
      if (!this.stopped && isPluginEnabled(this.values, entry)) this.fibers.set(id, this.ctx.use(plugin))
    }
  }
}
