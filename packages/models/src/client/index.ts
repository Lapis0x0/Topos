import type { Context } from '@topos/cordis'
import { modelsMessages } from '../i18n/index.ts'
import { RemoteModels } from './service.ts'

export * from '../shared/index.ts'
export { editModels } from './edits.ts'
export { modelsConfig, modelsValues, RemoteModels } from './service.ts'
export { Card, ModelSelect, useModelsConfig, type ModelSelectProps } from './settings/controls.tsx'
export { ProvidersSection } from './settings/ProvidersSection.tsx'

/** The models' client side: `ctx.models`, and the texts of its settings, which the page about AI shows. */
export function modelsClient(ctx: Context) {
  ctx.inject(['i18n'], (inner) => void inner.i18n.define(modelsMessages))
  ctx.use(RemoteModels)
}
