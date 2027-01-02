import type { Context } from '@topos/cordis'
import { ModelError, type Models, type ModelSlot } from '@topos/models/client'

/** The action that opens where models are set up. */
export const OPEN_MODELS = 'writing.models'

const toSettings = (ctx: Context) => ({ action: { id: OPEN_MODELS, label: ctx.i18n.t('writing.noModel.action') }, timeout: 10_000 })

/** The model service, once there is a model to ask; otherwise the person is told where to choose one. */
export function modelsFor(ctx: Context, slot: ModelSlot): Models | undefined {
  if (ctx.models.resolve(slot)) return ctx.models
  ctx.notifications.show({ message: ctx.i18n.t('writing.noModel'), ...toSettings(ctx) })
  return undefined
}

const codeOf = (error: unknown) => (error instanceof ModelError ? error.code : undefined)

/** Why there is no answer, in the person's language as far as it is known, else in the provider's words. */
export function reasonOf(ctx: Context, error: unknown): string {
  const code = codeOf(error)
  if (code === 'no-key') return ctx.i18n.t('writing.failed.noKey')
  if (code === 'timeout') return ctx.i18n.t('writing.failed.timeout')
  return error instanceof Error ? error.message : String(error)
}

export function tellFailure(ctx: Context, error: unknown): void {
  ctx.logger('writing').warn(error)
  const message = ctx.i18n.t('writing.failed', { reason: reasonOf(ctx, error) })
  ctx.notifications.show({ message, tone: 'danger', ...(codeOf(error) === 'no-key' ? toSettings(ctx) : {}) })
}
