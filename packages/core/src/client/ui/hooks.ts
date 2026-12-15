import { createContext, useContext, useSyncExternalStore } from 'react'
import type { Context } from '@topos/cordis'
import type { Observable } from '../store.ts'

/**
 * The client shell's context, which has every core service. Framework
 * components (rows, references, embeds, the placeholder) read core services
 * from it, so a plugin using them needs no `inject` of its own for them.
 * Nothing a plugin registers belongs here: it would outlive the plugin.
 */
export const FrameworkContext = createContext<Context | null>(null)

/** The shell's context, for framework components (see `FrameworkContext`). */
export function useFramework(): Context {
  const ctx = useContext(FrameworkContext)
  if (!ctx) throw new Error('useFramework() used outside the Topos client shell')
  return ctx
}

/**
 * The context of the plugin whose view a component is in. Every page and
 * card view is wrapped in its own plugin's context, so what a component
 * registers with it (`ctx.on`, `ctx.effect`) goes when that plugin unloads.
 */
export const CordisContext = createContext<Context | null>(null)

/** The context of the plugin whose view this component is in (see `CordisContext`). */
export function useCtx(): Context {
  const ctx = useContext(CordisContext)
  if (!ctx) throw new Error('useCtx() used outside a view')
  return ctx
}

/** Read an `Observable` and re-render when it changes. */
export function useObservable<T>(observable: Observable<T>): T {
  return useSyncExternalStore(observable.subscribe, observable.getSnapshot, observable.getSnapshot)
}

/** A translator that re-renders the component when the locale or the messages change. */
export function useT(ctx: Context): Context['i18n']['t'] {
  useObservable(ctx.i18n.version)
  return (key, params) => ctx.i18n.t(key, params)
}
