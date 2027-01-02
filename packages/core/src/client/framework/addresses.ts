import { Service, type Context } from '@topos/cordis'
import type { DotColor, IconSource } from '@topos/ui'
import { extname, inspectRegistrations, isToposError, parseAddress, type AddressPattern, type ParsedAddress } from '../../shared/index.ts'
import { Observable } from '../store.ts'
import { LiveCache, type LiveSource } from './live.ts'

declare module '@topos/cordis' {
  interface Context {
    addresses: Addresses
  }
}

/**
 * What the interface needs to show an address anywhere: in a sentence, as a
 * row, on a card or as a page header. Rows and references are drawn by the
 * framework from this alone.
 */
export interface Descriptor {
  icon: IconSource
  title: string
  /** Where it sits, shown as that address's title. */
  location?: string
  /** One short line: `612 字`, `14 张卡片`. */
  meta?: string
  /** Plain text standing for the content. */
  preview?: string
  /** A colored dot in place of the icon, for things like tags. */
  dot?: DotColor
  /**
   * A checkbox in place of the icon, for things that are done or not (a
   * task). Toggling it runs the action `toggle` on the address; the
   * descriptor then reports the new state.
   */
  check?: { checked: boolean; toggle: string }
  /** Whether a reference in running text shows the icon. Notes, the default kind of thing, do not. Default true. */
  iconInReferences?: boolean
}

export type DescriptorState =
  | { status: 'loading' }
  /** The provider says nothing is at this address, such as a link to a note not yet written. */
  | { status: 'missing' }
  /** No plugin claims this kind of address. */
  | { status: 'unclaimed' }
  /** The string is not an address. */
  | { status: 'invalid' }
  | { status: 'ready'; descriptor: Descriptor }

export interface DescribeOptions {
  /** Also produce the costly parts, `meta` and `preview`. Rows that show only titles leave it off. */
  details?: boolean
}

/** Claims one kind of address and describes what is at each. */
export interface AddressProvider {
  id: string
  /** `path` for vault paths, files and folders alike; otherwise the `topos:` type it owns. */
  scheme: 'path' | { type: string }
  /**
   * The addresses these can be about, named by the `of` parameter (the
   * backlinks of any file, the outline of a `.md` note). One without `of`
   * follows the current tab when its address matches; pinning writes it into
   * `of`.
   */
  subject?: readonly AddressPattern[]
  /**
   * Parameters that hold addresses, besides `of` (which always does), and
   * `'path'` when the `topos:` path is a vault path (`topos:git/log/学习/a.md`).
   * When a file is renamed, these follow it.
   */
  addressParams?: readonly string[]
  /** Describes it for as long as nobody else does: what stands for a plugin that is switched off. */
  standIn?: boolean
  /** Shows it, when it has a place of its own and is never a tab, as the settings are. */
  open?(address: ParsedAddress): void
  /**
   * Start describing `address`: call `emit` now or later with the descriptor,
   * and again whenever it changes; `null` means nothing is there. Return a
   * function that stops.
   */
  describe(address: ParsedAddress, emit: (descriptor: Descriptor | null) => void, options: Required<DescribeOptions>): () => void
}

/** What a file-type plugin adds to the description of its files. */
export interface FileType {
  id: string
  /** Lower-case, without the dot. */
  extensions: readonly string[]
  icon: IconSource
  /** Title `note` for `note.md`. Default false: `photo.png` keeps its extension. */
  hideExtension?: boolean
  /** See `Descriptor.iconInReferences`. Default true. */
  iconInReferences?: boolean
  /** How a place inside one of its files (what follows `#`) is shown. Default: a link icon and the fragment itself. */
  fragment?(fragment: string): Pick<Descriptor, 'icon' | 'title'>
  /** Start producing the costly parts for one file, while someone shows them. Return a function that stops. */
  details?(path: string, emit: (details: Pick<Descriptor, 'meta' | 'preview'>) => void): () => void
}

interface Registered<T> {
  value: T
}

const schemeKey = (scheme: AddressProvider['scheme']) => (scheme === 'path' ? 'path' : `topos:${scheme.type}`)
const UNCLAIMED: DescriptorState = { status: 'unclaimed' }
const NO_ADDRESS: LiveSource<DescriptorState> = { getSnapshot: () => UNCLAIMED, subscribe: () => () => {} }

/**
 * The address registry (`ctx.addresses`): which plugin describes which kind
 * of address, and the live descriptions everyone shows. A kind of address
 * belongs to one provider, stand-ins aside; a second claim is an error.
 */
export class Addresses extends Service {
  readonly providers = new Observable<readonly Registered<AddressProvider>[]>([])
  readonly fileTypes = new Observable<readonly Registered<FileType>[]>([])
  private cache: LiveCache<DescriptorState>

  constructor(ctx: Context) {
    super(ctx, 'addresses')
    this.cache = new LiveCache<DescriptorState>(
      () => ({ status: 'loading' }),
      (key, set) => this.produce(key, set),
    )
    const restart = () => this.cache.restart()
    this.providers.subscribe(restart)
    this.fileTypes.subscribe(restart)
  }

  [inspectRegistrations]() {
    return {
      providers: this.providers.getSnapshot().map((entry) => entry.value.id),
      fileTypes: this.fileTypes.getSnapshot().map((entry) => entry.value.id),
    }
  }

  /** Claim a kind of address. Returns a disposer; unloading the caller also removes it. */
  register(provider: AddressProvider): () => void {
    const key = schemeKey(provider.scheme)
    const taken = this.provider(key)
    if (taken && !taken.standIn && !provider.standIn)
      throw new Error(`"${provider.id}" claims ${key}, which "${taken.id}" already describes`)
    const entry = { value: provider }
    return this.ctx.effect(() => {
      this.providers.set([...this.providers.getSnapshot(), entry])
      return () => this.providers.set(this.providers.getSnapshot().filter((other) => other !== entry))
    }, `addresses.register(${provider.id})`) as () => void
  }

  /** Describe a file type. The latest registration for an extension wins. Returns a disposer. */
  registerFileType(type: FileType): () => void {
    const entry = { value: type }
    return this.ctx.effect(() => {
      this.fileTypes.set([...this.fileTypes.getSnapshot(), entry])
      return () => this.fileTypes.set(this.fileTypes.getSnapshot().filter((other) => other !== entry))
    }, `addresses.registerFileType(${type.id})`) as () => void
  }

  /** What `address` can be about, if it is of a kind that is about another address (see `AddressProvider.subject`). */
  subjectOf(address: ParsedAddress): readonly AddressPattern[] | undefined {
    if (address.scheme !== 'topos') return undefined
    return this.provider(`topos:${address.type}`)?.subject
  }

  /** The parameters of a `topos:` type that hold addresses: `of`, and what its provider declares (see `AddressProvider.addressParams`). */
  addressParamsOf = (type: string): readonly string[] => ['of', ...(this.provider(`topos:${type}`)?.addressParams ?? [])]

  /** What shows `address` in a place of its own, if it has one (see `AddressProvider.open`). */
  openerOf(address: ParsedAddress): AddressProvider['open'] {
    return address.scheme === 'topos' ? this.provider(`topos:${address.type}`)?.open : undefined
  }

  private provider(key: string): AddressProvider | undefined {
    const claims = this.providers.getSnapshot().filter(({ value }) => schemeKey(value.scheme) === key)
    return (claims.find(({ value }) => !value.standIn) ?? claims[0])?.value
  }

  /** The file type for a path, by its extension. */
  fileType(path: string): FileType | undefined {
    const ext = extname(path)
    return this.fileTypes.getSnapshot().findLast((entry) => entry.value.extensions.includes(ext))?.value
  }

  /** The live description of an address; `undefined` gives a source that never describes anything. */
  watch(address: string | undefined, options: DescribeOptions = {}): LiveSource<DescriptorState> {
    if (address === undefined) return NO_ADDRESS
    return this.cache.source(`${options.details ? 'd' : 's'}${address}`)
  }

  private produce(key: string, set: (state: DescriptorState) => void): () => void {
    const details = key[0] === 'd'
    let parsed: ParsedAddress
    try {
      parsed = parseAddress(key.slice(1))
    } catch (error) {
      if (!isToposError(error, 'INVALID_ADDRESS')) throw error
      set({ status: 'invalid' })
      return () => {}
    }
    const provider = this.provider(parsed.scheme === 'path' ? 'path' : `topos:${parsed.type}`)
    if (!provider) {
      set({ status: 'unclaimed' })
      return () => {}
    }
    set({ status: 'loading' })
    return provider.describe(parsed, (descriptor) => set(descriptor ? { status: 'ready', descriptor } : { status: 'missing' }), { details })
  }
}
