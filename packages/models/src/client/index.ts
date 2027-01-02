import type { Context } from '@topos/cordis'
import { RemoteModels } from './service.ts'

export * from '../shared/index.ts'
export { modelsConfig, modelsValues, RemoteModels } from './service.ts'

/** The models' client side: `ctx.models`. */
export function modelsClient(ctx: Context) {
  ctx.use(RemoteModels)
}
