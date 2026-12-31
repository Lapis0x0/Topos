import type { CliRuntimeFactory, CliRuntimeFactoryDeps } from '../../../core/cli-runtime/types.ts'

export type OmpRuntimeFactoryDeps = CliRuntimeFactoryDeps

/**
 * Builds the omp runtime factory. omp runs on pi's protocol engine with its
 * own dialect, so this mirrors `createPiRuntimeFactory` exactly — including
 * having no shared pooled host to warm or dispose (see `PiCliRuntime`'s class
 * doc for why that model does not apply here).
 */
export const createOmpRuntimeFactory = async (_deps: OmpRuntimeFactoryDeps): Promise<CliRuntimeFactory> => {
  const [{ PiCliRuntime }, { OMP_RUNTIME_DIALECT }] = await Promise.all([import('../pi/PiCliRuntime.ts'), import('./dialect.ts')])
  return {
    create: (createDeps) =>
      new PiCliRuntime({
        host: createDeps.host,
        vaultPath: createDeps.vaultPath,
        dialect: OMP_RUNTIME_DIALECT,
      }),
  }
}
