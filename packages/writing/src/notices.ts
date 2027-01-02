import type { Context } from '@topos/cordis'
import { modelsOf, type Models, type ModelSlot } from './models.ts'

/** The action that opens where models are set up. */
export const OPEN_MODELS = 'writing.models'

/** The model service, once there is a model to ask; otherwise the person is told where to choose one. */
export function modelsFor(ctx: Context, slot: ModelSlot): Models | undefined {
  const models = modelsOf(ctx)
  if (models?.resolve(slot)) return models
  ctx.notifications.show({
    message: ctx.i18n.t('writing.noModel'),
    action: { id: OPEN_MODELS, label: ctx.i18n.t('writing.noModel.action') },
    timeout: 10_000,
  })
  return undefined
}

export function tellFailure(ctx: Context, error: unknown): void {
  ctx.logger('writing').warn(error)
  const reason = error instanceof Error ? error.message : String(error)
  ctx.notifications.show({ message: ctx.i18n.t('writing.failed', { reason }), tone: 'danger' })
}
