import type { Context } from '@topos/cordis'
import { ModelError, OPEN_MODEL_SETTINGS, type Models, type ModelSlot } from '@topos/models/client'

const toSettings = (ctx: Context) => ({ action: { id: OPEN_MODEL_SETTINGS, label: ctx.i18n.t('writing.noModel.action') }, timeout: 10_000 })

/** The model service, once there is a model to ask; otherwise the person is told where to choose one. */
export function modelsFor(ctx: Context, slot: ModelSlot): Models | undefined {
  if (ctx.models.resolve(slot)) return ctx.models
  ctx.notifications.show({ message: ctx.i18n.t('writing.noModel'), ...toSettings(ctx) })
  return undefined
}

const codeOf = (error: unknown) => (error instanceof ModelError ? error.code : undefined)
/** The provider answered that it does not take the key. */
const isRefused = (error: unknown) => error instanceof ModelError && (error.status === 401 || error.status === 403)

/** Why there is no answer, in the person's language as far as it is known, else in the provider's words. */
export function reasonOf(ctx: Context, error: unknown): string {
  const code = codeOf(error)
  if (code === 'no-key') return ctx.i18n.t('writing.failed.noKey')
  if (isRefused(error)) return ctx.i18n.t('writing.failed.refused')
  if (code === 'timeout') return ctx.i18n.t('writing.failed.timeout')
  return error instanceof Error ? error.message : String(error)
}

export function tellFailure(ctx: Context, error: unknown): void {
  ctx.logger('writing').warn(error)
  const message = ctx.i18n.t('writing.failed', { reason: reasonOf(ctx, error) })
  ctx.notifications.show({ message, tone: 'danger', ...(codeOf(error) === 'no-key' || isRefused(error) ? toSettings(ctx) : {}) })
}
