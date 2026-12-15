import { Service, type Context } from '@topos/cordis'
import type { RowDecoration } from '@topos/ui'
import { inspectRegistrations, isToposError, parseAddress, type ParsedAddress } from '../../shared/index.ts'
import { Observable } from '../store.ts'
import { LiveCache, type LiveSource } from './live.ts'

declare module '@topos/cordis' {
  interface Context {
    decorations: Decorations
  }
}

/** One small mark on someone else's address: `同步冲突`, `未读`. */
export interface Mark {
  label: string
  tone?: 'neutral' | 'danger'
}

/**
 * Adds marks to addresses it knows something about. This is the only way a
 * plugin puts something on another plugin's rows and references (architecture
 * §5), so every mark looks the same wherever the address shows.
 */
export interface DecorationProvider {
  id: string
  /** Start marking `address`: call `emit` with its marks now or later, `[]` for none. Return a function that stops. */
  decorate(address: ParsedAddress, emit: (marks: readonly Mark[]) => void): () => void
}

const NONE: readonly RowDecoration[] = []
const NO_ADDRESS: LiveSource<readonly RowDecoration[]> = { getSnapshot: () => NONE, subscribe: () => () => {} }

/** The decoration registry (`ctx.decorations`) and the merged marks of each watched address. */
export class Decorations extends Service {
  readonly providers = new Observable<readonly { value: DecorationProvider }[]>([])
  private cache: LiveCache<readonly RowDecoration[]>

  constructor(ctx: Context) {
    super(ctx, 'decorations')
    this.cache = new LiveCache<readonly RowDecoration[]>(
      () => NONE,
      (address, set) => this.produce(address, set),
    )
    this.providers.subscribe(() => this.cache.restart())
  }

  [inspectRegistrations]() {
    return this.providers.getSnapshot().map((entry) => entry.value.id)
  }

  /** Returns a disposer; unloading the caller also removes it. */
  register(provider: DecorationProvider): () => void {
    const entry = { value: provider }
    return this.ctx.effect(() => {
      this.providers.set([...this.providers.getSnapshot(), entry])
      return () => this.providers.set(this.providers.getSnapshot().filter((other) => other !== entry))
    }, `decorations.register(${provider.id})`) as () => void
  }

  /** The marks on an address, from every provider in registration order. */
  watch(address: string | undefined): LiveSource<readonly RowDecoration[]> {
    return address === undefined ? NO_ADDRESS : this.cache.source(address)
  }

  private produce(address: string, set: (marks: readonly RowDecoration[]) => void): () => void {
    let parsed: ParsedAddress
    try {
      parsed = parseAddress(address)
    } catch (error) {
      if (!isToposError(error, 'INVALID_ADDRESS')) throw error
      return () => {}
    }
    const providers = this.providers.getSnapshot().map((entry) => entry.value)
    const byProvider = new Map<string, readonly RowDecoration[]>()
    const publish = () => {
      const merged = providers.flatMap((provider) => byProvider.get(provider.id) ?? NONE)
      set(merged.length ? merged : NONE)
    }
    const stops = providers.map((provider) =>
      provider.decorate(parsed, (marks) => {
        byProvider.set(
          provider.id,
          marks.map((mark, index) => ({ id: `${provider.id}:${index}`, label: mark.label, tone: mark.tone })),
        )
        publish()
      }),
    )
    // Publish even when no provider emitted, so marks of a provider that just left are cleared.
    publish()
    return () => stops.forEach((stop) => stop())
  }
}
