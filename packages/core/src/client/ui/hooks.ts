import { createContext, useContext, useSyncExternalStore } from 'react'
import type { Context } from '@topos/cordis'
import type { Observable } from '../store.ts'

/** The Cordis context of the client shell, for components that are not handed one. */
export const CordisContext = createContext<Context | null>(null)

export function useCtx(): Context {
  const ctx = useContext(CordisContext)
  if (!ctx) throw new Error('useCtx() used outside the Topos client shell')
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
