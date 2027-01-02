import type { Context } from '@topos/cordis'
import { ModelError, type Models } from '@topos/models/client'
import type { WriterHost } from '../../platform/types.ts'

/** The action of `@topos/writing` that opens where models are set up. */
const OPEN_MODELS = 'writing.models'

/** The model the person chose for writing. The models may be switched off, and a board does without them then. */
export function createWriter(ctx: Context): WriterHost {
  const models = () => ctx.get('models', false) as Models | undefined
  const t = (key: string) => ctx.i18n.t(`whiteboard.cardAi.${key}`)
  return {
    isAvailable: () => models() !== undefined,
    isReady: () => {
      if (models()?.resolve('writing')) return true
      const action = ctx.actions.get(OPEN_MODELS) && { id: OPEN_MODELS, label: t('chooseModel') }
      ctx.notifications.show({ message: t('noModel'), action, timeout: 10_000 })
      return false
    },
    async *write({ system, prompt, signal }) {
      try {
        yield* models()!.stream({ model: 'writing', system, messages: [{ role: 'user', content: prompt }], signal })
      } catch (error) {
        if (!(error instanceof ModelError)) throw error
        if (error.code === 'no-key') throw new Error(t('noKey'), { cause: error })
        if (error.code === 'timeout') throw new Error(t('timeout'), { cause: error })
        throw error
      }
    },
  }
}
