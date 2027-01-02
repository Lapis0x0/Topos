import { Service, type Context, type Fiber } from '@topos/cordis'
import type { IconSource } from '@topos/ui'
import { extname, isPluginEnabled, parseAddress, PLUGINS_CONFIG, type PluginSwitch } from '../shared/index.ts'
import type { FileType } from './framework/addresses.ts'
import { Observable } from './store.ts'

declare module '@topos/cordis' {
  interface Context {
    plugins: PluginManager
  }
}

type Plugin = (ctx: Context) => void

/** A plugin the user can switch on and off. */
export interface OptionalPlugin extends PluginSwitch {
  title: () => string
  description?: () => string
  icon: IconSource
  /** Brings in its code: with `import()`, one that is off costs nothing but this entry. */
  load: () => Plugin | Promise<Plugin>
  /** The page of its settings, if it registers one. */
  settings?: string
  /**
   * What only it can show. While it is off these keep their icon and name,
   * and their page says which plugin they belong to.
   */
  shows?: {
    files?: readonly Omit<FileType, 'id' | 'details' | 'fragment'>[]
    addresses?: readonly { type: string; title: () => string; icon: IconSource }[]
  }
}

/** `failed`: its code could not be brought in. It is tried again when asked to (`retry`) or switched. */
export type PluginState = 'off' | 'loading' | 'on' | 'failed'

export interface PluginManagerConfig {
  catalog: readonly OptionalPlugin[]
}

/** How long until what could not be saved is tried again, in milliseconds. */
const AGAIN = 1000

/**
 * The optional plugins of this build (`ctx.plugins`): loads the ones switched
 * on in the vault's `plugins` configuration and loads or unloads them when
 * the switch changes, without a reload. The host follows the same switches
 * with its side of them (`ctx.hostPlugins`).
 */
export class PluginManager extends Service {
  static inject = ['config', 'addresses', 'i18n', 'views']

  readonly catalog: readonly OptionalPlugin[]
  /** How each plugin is now. Until the switches have been read, `loading`. */
  readonly states: Observable<ReadonlyMap<string, PluginState>>
  /** Ids of the plugins currently loaded. */
  readonly loaded = new Observable<ReadonlySet<string>>(new Set())
  private fibers = new Map<string, Fiber>()
  /** The plugins being loaded or unloaded. */
  private working = new Map<string, Promise<void>>()
  /** The switch on its way to the file. */
  private writing: Promise<unknown> = Promise.resolve()
  private halts = new Map<string, Set<() => readonly string[]>>()
  private stopped = false

  constructor(ctx: Context, config: PluginManagerConfig) {
    super(ctx, 'plugins')
    this.catalog = config.catalog
    this.states = new Observable<ReadonlyMap<string, PluginState>>(new Map(this.catalog.map(({ id }) => [id, 'loading'])))
  }

  async *[Service.init]() {
    yield () => {
      this.stopped = true
    }
    for (const entry of this.catalog) this.standIn(entry)
    await this.ctx.config.ready(PLUGINS_CONFIG)
    this.sync()
    yield this.ctx.config.values(PLUGINS_CONFIG).subscribe(() => this.sync())
  }

  /** Whether a plugin is switched on (whether or not it has finished loading). */
  isEnabled(id: string): boolean {
    const entry = this.catalog.find((p) => p.id === id)
    return entry !== undefined && isPluginEnabled(this.ctx.config.values(PLUGINS_CONFIG).getSnapshot(), entry)
  }

  /** Switch a plugin on or off for this vault, and wait until it is. */
  async setEnabled(id: string, on: boolean): Promise<void> {
    // one after another: each writes all the switches
    const written = this.writing.then(async () => {
      await this.ctx.config.ready(PLUGINS_CONFIG)
      const { enabled = {} } = this.ctx.config.get<{ enabled?: Record<string, boolean> }>(PLUGINS_CONFIG, {})
      await this.ctx.config.update(PLUGINS_CONFIG, { enabled: { ...enabled, [id]: on } })
    })
    this.writing = written.catch(() => {})
    await written
    this.sync()
    await this.working.get(id)
  }

  /** Try once more to load a plugin that failed. */
  retry(id: string): void {
    if (this.states.getSnapshot().get(id) === 'failed') this.setState(id, 'loading')
    this.sync()
  }

  /** The plugin that alone can show `address`, or has the page of the settings it names. */
  ownerOf(address: string): OptionalPlugin | undefined {
    const target = parseAddress(address)
    if (target.scheme === 'path') {
      const extension = extname(target.path)
      return this.catalog.find(({ shows }) => shows?.files?.some(({ extensions }) => extensions.includes(extension)))
    }
    if (target.type === 'settings') {
      const page = target.path.split('/')[0]
      return this.catalog.find(({ settings }) => settings !== undefined && settings === page)
    }
    return this.catalog.find(({ shows }) => shows?.addresses?.some(({ type }) => type === target.type))
  }

  /**
   * Say what would be cut short if `id` were switched off now: `work` answers
   * with a sentence for each thing. Returns a disposer; unloading the caller
   * also removes it.
   */
  onSwitchOff(id: string, work: () => readonly string[]): () => void {
    return this.ctx.effect(() => {
      const halts = this.halts.get(id) ?? new Set()
      this.halts.set(id, halts.add(work))
      return () => void halts.delete(work)
    }, `plugins.onSwitchOff(${id})`) as () => void
  }

  /** What switching `id` off would cut short, in sentences for the person. */
  underway(id: string): string[] {
    return [...(this.halts.get(id) ?? [])].flatMap((work) => work())
  }

  /** What tells the addresses of a plugin from unknown ones while it is not there. Its own registrations go first. */
  private standIn({ id, shows }: OptionalPlugin): void {
    shows?.files?.forEach((type, i) => this.ctx.addresses.registerFileType({ ...type, id: `${id}.off.${i}` }))
    for (const { type, title, icon } of shows?.addresses ?? []) {
      this.ctx.addresses.register({
        id: `${id}.off.${type}`,
        scheme: { type },
        standIn: true,
        describe: (_, emit) => {
          const update = () => emit({ icon, title: title() })
          update()
          return this.ctx.i18n.version.subscribe(update)
        },
      })
    }
  }

  private sync(): void {
    for (const entry of this.catalog) {
      // one at a time, which looks again before it ends
      if (this.working.has(entry.id)) continue
      const work = this.settle(entry)
        .catch((error: unknown) => this.ctx.logger('plugins').error(error))
        .finally(() => {
          this.working.delete(entry.id)
          // switched just as the last look was over
          if (!this.stopped && !this.isSettled(entry)) this.sync()
        })
      this.working.set(entry.id, work)
    }
  }

  private isSettled({ id }: OptionalPlugin): boolean {
    if (this.isEnabled(id)) return this.fibers.has(id) || this.states.getSnapshot().get(id) === 'failed'
    return this.states.getSnapshot().get(id) === 'off'
  }

  private async settle(entry: OptionalPlugin): Promise<void> {
    while (!this.stopped && !this.isSettled(entry)) {
      const fiber = this.fibers.get(entry.id)
      if (fiber) await this.unload(entry.id, fiber)
      else if (this.isEnabled(entry.id)) await this.load(entry)
      else this.setState(entry.id, 'off')
    }
  }

  private async load(entry: OptionalPlugin): Promise<void> {
    const { id } = entry
    this.setState(id, 'loading')
    try {
      // the host reads the switch from the file
      await this.writing
      const plugin = await entry.load()
      if (this.stopped || !this.isEnabled(id)) return
      const fiber = this.ctx.use(plugin)
      this.fibers.set(id, fiber)
      await fiber
      this.setState(id, 'on')
    } catch (error) {
      this.ctx.logger('plugins').error(error)
      this.setState(id, 'failed')
    }
  }

  private async unload(id: string, fiber: Fiber): Promise<void> {
    // it stays until nothing would be lost
    if (!(await this.save(id))) return
    if (this.stopped || this.isEnabled(id)) return
    this.fibers.delete(id)
    this.setState(id, 'off')
    this.ctx.views.withdraw(fiber)
    // its pages are taken down in a moment, and save what was still being typed in them
    do {
      await new Promise((done) => setTimeout(done))
    } while (!this.stopped && !(await this.save(id)))
    await fiber.dispose()
  }

  private async save(id: string): Promise<boolean> {
    try {
      await this.ctx.parallel('client/saving')
      return true
    } catch (error) {
      this.ctx.logger('plugins').warn('kept "%s" for now: %s', id, error)
      await new Promise((done) => setTimeout(done, AGAIN))
      return false
    }
  }

  private setState(id: string, state: PluginState): void {
    if (this.states.getSnapshot().get(id) === state) return
    this.states.set(new Map(this.states.getSnapshot()).set(id, state))
    const loaded = this.loaded.getSnapshot()
    if (loaded.has(id) === (state === 'on')) return
    this.loaded.set(new Set(this.catalog.map(({ id }) => id).filter((other) => (other === id ? state === 'on' : loaded.has(other)))))
  }
}
