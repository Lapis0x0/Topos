import type { Context } from '@topos/cordis'
import { settingsAddress } from '@topos/core/client'
import { modelsMessages } from '../i18n/index.ts'
import { RemoteModels } from './service.ts'

export * from '../shared/index.ts'
export { editModels } from './edits.ts'
export { modelsConfig, modelsValues, RemoteModels } from './service.ts'
export { Card, ModelSelect, useModelsConfig, type ModelSelectProps } from './settings/controls.tsx'
export { ProvidersSection } from './settings/ProvidersSection.tsx'

const SETTINGS_SECTION = 'ai/models'
/** The action that opens where models are set up, for whoever finds that there is none to ask. */
export const OPEN_MODEL_SETTINGS = 'models.settings'

function openSettings(ctx: Context) {
  ctx.actions.register({
    id: OPEN_MODEL_SETTINGS,
    title: () => ctx.i18n.t('models.open'),
    icon: 'settings',
    group: 'open',
    available: () => ctx.settings.sections.getSnapshot().some(({ id }) => id === SETTINGS_SECTION),
    run: () => void ctx.workspace.openModal(settingsAddress(SETTINGS_SECTION)),
  })
}
openSettings.inject = ['actions', 'i18n', 'settings', 'workspace']

/** The models' client side: `ctx.models`, and the texts of its settings, which the page about AI shows. */
export function modelsClient(ctx: Context) {
  ctx.inject(['i18n'], (inner) => void inner.i18n.define(modelsMessages))
  ctx.use(RemoteModels)
  ctx.use(openSettings)
}
