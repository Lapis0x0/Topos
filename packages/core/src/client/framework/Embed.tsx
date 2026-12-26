import { createContext, useContext, type ReactNode } from 'react'
import type { Context } from '@topos/cordis'
import { Card, Ref } from '@topos/ui'
import { isToposError, parseAddress, formatAddress, type ParsedAddress } from '../../shared/index.ts'
import { CordisContext, FrameworkContext, useFramework, useObservable, useT } from '../ui/hooks.ts'
import { AddressRef, AddressRow, titleOf, useDescriptor } from './AddressViews.tsx'
import { openAddress } from './open.ts'
import { ViewBoundary } from './ViewBoundary.tsx'
import type { EmbedScale } from './views.ts'

/** Cards inside cards stop here even without a cycle, so a wide web of embeds stays readable. */
export const MAX_EMBED_DEPTH = 4

const EmbedChainContext = createContext<readonly string[]>([])

/**
 * The addresses whose cards (or page) the caller is inside, outermost first.
 * Views that render embeds outside React, such as statically rendered
 * Markdown, pass it along so the framework can still see cycles.
 */
export function useEmbedChain(): readonly string[] {
  return useContext(EmbedChainContext)
}

/** Start an embed chain: a page wraps its view in one holding its own address. */
export function EmbedChain({ chain, children }: { chain: readonly string[]; children: ReactNode }) {
  return <EmbedChainContext.Provider value={chain}>{children}</EmbedChainContext.Provider>
}

export interface EmbedProps {
  address: string
  scale: EmbedScale
  /** Text to show instead of the title at reference size, such as a link's alias. */
  label?: string
  /** For cards: the framework's frame (title bar, folding), or none, for a host that draws its own. Default `'frame'`. */
  chrome?: 'frame' | 'none'
  /** For cards: let the person edit the content in place (see `CardViewProps.editable`). Default false. */
  editable?: boolean
}

/**
 * One address shown inside another view, at reference, row or card size.
 * The framework draws references and rows; a card is the framework's frame
 * around the best card view for the address. When the address is already
 * one of the cards (or the page) this one is inside, it is shown as a
 * reference instead, with a note saying so.
 */
export function Embed({ address, scale, label, chrome, editable }: EmbedProps) {
  const ctx = useFramework()
  const chain = useEmbedChain()
  let target: ParsedAddress
  try {
    target = parseAddress(address)
  } catch (error) {
    if (!isToposError(error, 'INVALID_ADDRESS')) throw error
    return <AddressRef address={address} label={label} />
  }
  const normalized = formatAddress(target)
  if (scale === 'reference') return <AddressRef address={normalized} label={label} />
  if (scale === 'row') return <AddressRow address={normalized} />
  if (chain.includes(normalized)) return <EmbedCycle ctx={ctx} address={normalized} />
  if (chain.length >= MAX_EMBED_DEPTH) return <AddressRef address={normalized} label={label} />
  return <AddressCard address={normalized} className="topos-embed-card" chrome={chrome} editable={editable} />
}

function EmbedCycle({ ctx, address }: { ctx: Context; address: string }) {
  const t = useT(ctx)
  const title = titleOf(useDescriptor(ctx, address), address)
  return (
    <span className="topos-embed-cycle" data-address={address}>
      <Ref title={title} icon="loop" />
      <span className="topos-embed-cycle-hint">{t('core.embed.cycle', { name: title })}</span>
    </span>
  )
}

export interface AddressCardProps {
  /** A normalized address. */
  address: string
  /** Buttons at the right of the card's header. */
  actions?: ReactNode
  /** What clicking the title does, in place of opening the address. */
  onOpen?: () => void
  className?: string
  /** The framework's frame, or none (see `EmbedProps.chrome`). Default `'frame'`. */
  chrome?: 'frame' | 'none'
  /** Let the person edit the content in place. Default false. */
  editable?: boolean
}

/**
 * An address at card size, without the cycle check `Embed` makes: the
 * framework's frame around the best card view, or around the descriptor's
 * preview when no card view claims the address. Floats use it directly.
 */
export function AddressCard({ address, actions, onOpen, className, chrome = 'frame', editable = false }: AddressCardProps) {
  const ctx = useFramework()
  const chain = useEmbedChain()
  const target = parseAddress(address)
  const t = useT(ctx)
  useObservable(ctx.views.definitions)
  const view = ctx.views.resolve(target, 'card')
  const state = useDescriptor(ctx, address, !view)
  const icon = state.status === 'ready' ? state.descriptor.icon : 'file'
  const path = target.scheme === 'path' ? target.path : ''
  const open = () => void openAddress(ctx, address).catch((error: unknown) => ctx.logger('embed').warn(error))
  let body: ReactNode
  if (view?.scale === 'card') {
    const View = view.component
    body = (
      <ViewBoundary
        key={view.id}
        fallback={(error) => <p className="topos-view-error">{t('core.view.crashed', { message: error.message })}</p>}
      >
        <EmbedChainContext.Provider value={[...chain, address]}>
          <CordisContext.Provider value={view.ctx}>
            <View ctx={view.ctx} address={address} target={target} path={path} editable={editable} />
          </CordisContext.Provider>
        </EmbedChainContext.Provider>
      </ViewBoundary>
    )
  } else if (state.status === 'ready' && (state.descriptor.preview || state.descriptor.meta)) {
    body = <p className="topos-card-summary">{state.descriptor.preview || state.descriptor.meta}</p>
  } else if (state.status === 'missing') {
    body = <p className="topos-card-summary">{t('core.address.missing')}</p>
  }
  if (chrome === 'none') {
    return (
      <div className={className} data-address={address} data-view-address={address} data-view={view?.id} data-chrome="none">
        {body}
      </div>
    )
  }
  return (
    <div className={className} data-address={address} data-view-address={address} data-view={view?.id}>
      <Card
        icon={icon}
        title={titleOf(state, address)}
        onOpen={onOpen ?? open}
        expandLabel={t('core.card.expand')}
        collapseLabel={t('core.card.collapse')}
        actions={actions}
      >
        {body}
      </Card>
    </div>
  )
}

/** An embed with its chain and the shell context, for rendering in a root of its own (see `Views.embed`). */
export function DetachedEmbed({ shell, chain, ...props }: EmbedProps & { shell: Context; chain: readonly string[] }) {
  return (
    <FrameworkContext.Provider value={shell}>
      <EmbedChainContext.Provider value={chain}>
        <Embed {...props} />
      </EmbedChainContext.Provider>
    </FrameworkContext.Provider>
  )
}
