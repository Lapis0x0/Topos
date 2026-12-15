import { useMemo, useSyncExternalStore } from 'react'
import type { Context } from '@topos/cordis'
import { Ref, Row, type RowDecoration, type RowLeading, type RowProps, type RowTrailing } from '@topos/ui'
import { addressName, isToposError, parseAddress } from '../../shared/index.ts'
import { useFramework, useT } from '../ui/hooks.ts'
import type { Descriptor, DescriptorState } from './addresses.ts'
import type { LiveSource } from './live.ts'

function useLive<T>(source: LiveSource<T>): T {
  return useSyncExternalStore(source.subscribe, source.getSnapshot, source.getSnapshot)
}

/** The live description of an address (or of nothing, for `undefined`). */
export function useDescriptor(ctx: Context, address: string | undefined, details = false): DescriptorState {
  const source = useMemo(() => ctx.addresses.watch(address, { details }), [ctx, address, details])
  return useLive(source)
}

/** The marks other plugins put on an address, ready to draw: a mark with an action runs it on the address when clicked. */
export function useMarks(ctx: Context, address: string | undefined): readonly RowDecoration[] {
  const source = useMemo(() => ctx.decorations.watch(address), [ctx, address])
  const marks = useLive(source)
  return useMemo(
    () =>
      marks.map(({ action, ...mark }) =>
        action === undefined || address === undefined
          ? mark
          : { ...mark, onClick: () => void ctx.actions.run(action, { targets: [address] }) },
      ),
    [ctx, marks, address],
  )
}

/** The title to show for an address in any state. */
export function titleOf(state: DescriptorState, address: string): string {
  if (state.status === 'ready') return state.descriptor.title
  try {
    return addressName(parseAddress(address))
  } catch (error) {
    if (isToposError(error, 'INVALID_ADDRESS')) return address
    throw error
  }
}

function leadingOf(ctx: Context, address: string, descriptor: Descriptor): RowLeading {
  const { check } = descriptor
  if (check) {
    return {
      kind: 'checkbox',
      checked: check.checked,
      label: descriptor.title,
      onToggle: () => void ctx.actions.run(check.toggle, { targets: [address] }),
    }
  }
  return descriptor.dot ? { kind: 'dot', color: descriptor.dot } : { kind: 'icon', icon: descriptor.icon }
}

export interface AddressRowProps extends Omit<
  RowProps,
  'title' | 'leading' | 'trailing' | 'decorations' | 'loading' | 'unresolved' | 'error'
> {
  address: string
  /** What the end of the row shows: where the thing sits, its meta line, a part of the caller's, or nothing. Default nothing. */
  trailing?: 'location' | 'meta' | RowTrailing
}

/**
 * An address at row size. The look comes entirely from the address's
 * descriptor and the marks on it, so the same note reads the same in the file
 * tree, in search results, in backlinks and in an agent's reply. Like every
 * framework component it renders in the client shell's context, so the
 * plugin using it needs no services of its own for it.
 */
export function AddressRow({ address, trailing, ...rest }: AddressRowProps) {
  const ctx = useFramework()
  const t = useT(ctx)
  const state = useDescriptor(ctx, address, trailing === 'meta')
  const marks = useMarks(ctx, address)
  const location = useDescriptor(ctx, trailing === 'location' && state.status === 'ready' ? state.descriptor.location : undefined)
  const title = titleOf(state, address)
  const common = { ...rest, 'data-address': address } as RowProps & { 'data-address': string }

  switch (state.status) {
    case 'loading':
      return <Row {...common} title={title} loading />
    case 'invalid':
      return <Row {...common} title={title} error={t('core.address.invalid')} />
    case 'missing':
      return (
        <Row
          {...common}
          title={title}
          leading={{ kind: 'icon', icon: 'file' }}
          unresolved
          trailing={{ kind: 'text', text: t('core.address.missing') }}
        />
      )
    case 'unclaimed':
      return <Row {...common} title={title} leading={{ kind: 'icon', icon: 'file' }} decorations={marks} />
    case 'ready': {
      const { descriptor } = state
      let end: RowTrailing | undefined
      if (trailing === 'meta' && descriptor.meta) end = { kind: 'text', text: descriptor.meta }
      if (trailing === 'location' && location.status === 'ready') end = { kind: 'text', text: location.descriptor.title }
      if (typeof trailing === 'object') end = trailing
      return <Row {...common} title={descriptor.title} leading={leadingOf(ctx, address, descriptor)} trailing={end} decorations={marks} />
    }
  }
}

export interface AddressRefProps {
  address: string
  /** Text to show instead of the address's title, such as a link's alias. */
  label?: string
}

/** An address at reference size, inside running text. */
export function AddressRef({ address, label }: AddressRefProps) {
  const ctx = useFramework()
  const state = useDescriptor(ctx, address)
  const marks = useMarks(ctx, address)
  const title = label ?? titleOf(state, address)
  const icon = state.status === 'ready' && state.descriptor.iconInReferences !== false ? state.descriptor.icon : undefined
  // resting the pointer on a reference previews it (see `Previews`)
  return (
    <Ref
      title={title}
      icon={icon}
      unresolved={state.status === 'missing'}
      decorations={marks}
      data-address={address}
      data-preview={address}
    />
  )
}
