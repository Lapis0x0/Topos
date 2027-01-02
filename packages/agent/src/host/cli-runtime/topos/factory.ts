import type { CliRuntimeFactory } from '../../../core/cli-runtime/types.ts'
import { ToposRuntime, type ToposServices } from './ToposRuntime.ts'

export const createToposRuntimeFactory = (services: ToposServices): CliRuntimeFactory => ({
  create: ({ host, profileId }) => new ToposRuntime(host, services, profileId),
})
