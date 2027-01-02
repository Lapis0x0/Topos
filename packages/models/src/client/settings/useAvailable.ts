import { useEffect, useState } from 'react'
import type { Context } from '@topos/cordis'
import type { KnownModel } from '../../shared/index.ts'

/** The names of the models a provider offers, asked for once. */
export function useAvailable(ctx: Context, providerId: string, kind: 'chat' | 'embedding') {
  const [available, setAvailable] = useState<{ models: string[]; error?: string; loading: boolean }>({ models: [], loading: true })
  useEffect(() => {
    let gone = false
    const show = (found: { models: string[]; error?: string }) => !gone && setAvailable({ ...found, loading: false })
    ctx.remote
      .service('models')
      .available(providerId, kind)
      .then(show, (error: unknown) => show({ models: [], error: (error as Error).message }))
    return () => void (gone = true)
  }, [ctx, providerId, kind])
  return available
}

/** What is known of a model, once its name has been still for a moment. */
export function useKnown(ctx: Context, providerId: string, model: string): KnownModel {
  const [known, setKnown] = useState<KnownModel & { of?: string }>({})
  const name = model.trim()
  useEffect(() => {
    if (!name) return
    let gone = false
    const timer = setTimeout(() => {
      void ctx.remote
        .service('models')
        .describe(providerId, [name])
        .then(
          ([found]) => !gone && setKnown({ ...found, of: name }),
          () => {},
        )
    }, 200)
    return () => {
      gone = true
      clearTimeout(timer)
    }
  }, [ctx, providerId, name])
  return known.of === name ? known : {}
}
