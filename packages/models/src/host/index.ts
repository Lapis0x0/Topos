import type { Context } from '@topos/cordis'
import type {} from '@topos/core/host'
import { ModelError, type ModelsEvents, type ModelsRemoteApi, type Outcome } from '../shared/index.ts'
import { catalogModels, describeModel } from './catalog.ts'
import { listModels } from './http.ts'
import { HostModels, type ModelsHostConfig } from './models.ts'

export * from '../shared/index.ts'
export { HostModels, type ModelsHostConfig } from './models.ts'

declare module '@topos/core/host' {
  interface RemoteServices {
    models: ModelsRemoteApi
  }
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type -- merged into the interface core declares
  interface RemoteEvents extends ModelsEvents {}
}

/** `ctx.models` with what only the host has: pi's providers, and the addresses and keys behind them. */
export const hostModels = (ctx: Context) => ctx.models as HostModels

/** How long a list of models may take, and a model that is only being tried out. */
const LIST_TIMEOUT = 20_000
const TEST_TIMEOUT = 15_000

/** What clients may ask of the models. Keys come in and never go out. */
export function modelsRemote(ctx: Context) {
  const models = hostModels(ctx)
  const running = new Map<string, AbortController>()

  /** Do `work` for as long as someone listens to the topic of `id`. */
  async function whileWatched<T>(id: string, work: (signal: AbortSignal) => Promise<T>): Promise<Outcome<T>> {
    const topic = `models/stream/${id}` as const
    const stop = new AbortController()
    // noted before anything is waited for: the one who asks may leave at once
    running.set(topic, stop)
    if (!ctx.rpc.isWatched(topic)) stop.abort()
    try {
      return { ok: true, value: await work(stop.signal) }
    } catch (error) {
      const { code, status } = error instanceof ModelError ? error : { code: 'upstream' as const, status: undefined }
      return { ok: false, code, message: (error as Error).message, ...(status === undefined ? {} : { status }) }
    } finally {
      running.delete(topic)
    }
  }

  ctx.on('rpc/unwatched', (topic) => running.get(topic)?.abort())
  ctx.rpc.expose('models', {
    run: (id, request) =>
      whileWatched(id, async (signal) => {
        for await (const text of models.stream({ ...request, signal })) ctx.rpc.publish(`models/stream/${id}`, text)
        return null
      }),
    test: (id, model) =>
      whileWatched(id, async (signal) => {
        const from = performance.now()
        const messages = [{ role: 'user', content: 'Reply with the single word: ok' }] as const
        // one that only gets to thinking within these few tokens answers all the same
        for await (const _ of models.ask({ model, messages, maxTokens: 16, signal }, TEST_TIMEOUT)) return performance.now() - from
        throw new ModelError('upstream', 'the answer was empty: see whether the address is complete, for example its /v1')
      }),
    dimension: (id, model) => whileWatched(id, (signal) => models.dimension(model, signal)),

    async secrets(providerId) {
      const { baseUrl } = await models.provider(providerId)
      return models.secrets.info(providerId, baseUrl)
    },
    setSecrets: (providerId, change) => models.secrets.change(providerId, change),
    forgetSecrets: (providerId) => models.secrets.forget(providerId),

    async available(providerId, kind) {
      const provider = await models.provider(providerId)
      const secrets = await models.secrets.read(providerId, provider.baseUrl)
      try {
        return { models: await listModels(provider, secrets, kind, AbortSignal.timeout(LIST_TIMEOUT)) }
      } catch (error) {
        return { models: kind === 'chat' ? await catalogModels(provider) : [], error: (error as Error).message }
      }
    },
    async describe(providerId, names) {
      const provider = await models.provider(providerId)
      return Promise.all(names.map((name) => describeModel(provider, name)))
    },
  })
}
modelsRemote.inject = ['rpc', 'models']

/** The models' host side: `ctx.models`, and what clients may ask of it. */
export function modelsHost(ctx: Context, config: ModelsHostConfig) {
  ctx.use(HostModels, config)
  ctx.use(modelsRemote)
}
