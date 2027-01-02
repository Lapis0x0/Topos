import { Service, type Context } from '@topos/cordis'
import type { Observable } from '@topos/core/client'
import {
  modelFor,
  ModelError,
  Models,
  MODELS_CONFIG,
  readModelsConfig,
  refOf,
  type ModelRef,
  type ModelsConfig,
  type ModelsEvents,
  type ModelSlot,
  type ModelsRemoteApi,
  type Outcome,
  type TextRequest,
} from '../shared/index.ts'

declare module '@topos/core/client' {
  interface RemoteServices {
    models: ModelsRemoteApi
  }
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type -- merged into the interface core declares
  interface RemoteEvents extends ModelsEvents {}
}

/** Tells this page's calls from those of every other page. */
const PAGE = Math.random().toString(36).slice(2)

/** `ctx.models` in the browser: the host asks, and what comes back is passed on piece by piece. */
export class RemoteModels extends Models {
  static inject = ['config', 'remote']

  private calls = 0

  constructor(ctx: Context) {
    super(ctx)
  }

  async [Service.init]() {
    await this.ctx.config.ready(MODELS_CONFIG)
  }

  resolve(slot: ModelSlot): ModelRef | null {
    const model = modelFor(readModelsConfig(this.ctx.config.values(MODELS_CONFIG).getSnapshot()), slot)
    return model ? refOf(model) : null
  }

  async *stream({ signal, ...request }: TextRequest): AsyncGenerator<string> {
    const arrived: string[] = []
    let over = false
    let wake = () => {}
    const call = this.call(
      (api, id) => api.run(id, request),
      signal,
      (text) => {
        arrived.push(text)
        wake()
      },
    )
    const settle = () => {
      over = true
      wake()
    }
    call.result.then(settle, settle)
    try {
      for (;;) {
        signal?.throwIfAborted()
        const text = arrived.shift()
        if (text !== undefined) yield text
        else if (over) break
        else await new Promise<void>((done) => (wake = done))
      }
      await call.result
    } finally {
      call.leave()
    }
  }

  /** See `ModelsRemoteApi.test`. */
  test(model: ModelRef, signal?: AbortSignal): Promise<number> {
    return this.call((api, id) => api.test(id, model), signal).result
  }

  /** See `ModelsRemoteApi.dimension`. */
  dimension(model: ModelRef, signal?: AbortSignal): Promise<number> {
    return this.call((api, id) => api.dimension(id, model), signal).result
  }

  /** A call the host gives up, connection to the provider and all, as soon as nobody listens here. */
  private call<T>(
    start: (api: ReturnType<typeof apiOf>, id: string) => Promise<Outcome<T>>,
    signal?: AbortSignal,
    hear: (text: string) => void = () => {},
  ): { result: Promise<T>; leave(): void } {
    const id = `${PAGE}-${++this.calls}`
    const leave = this.ctx.remote.subscribe(`models/stream/${id}`, hear)
    const result = new Promise<T>((done, fail) => {
      const aborted = () => {
        leave()
        fail(signal!.reason as Error)
      }
      if (signal?.aborted) return aborted()
      signal?.addEventListener('abort', aborted)
      start(apiOf(this.ctx), id)
        .then((outcome) => {
          if (outcome.ok) done(outcome.value)
          else fail(new ModelError(outcome.code, outcome.message, outcome.status))
        }, fail)
        .finally(() => {
          signal?.removeEventListener('abort', aborted)
          leave()
        })
    })
    return { result, leave }
  }
}

const apiOf = (ctx: Context) => ctx.remote.service('models')

/** The settings file, observable: the providers, their models and which is chosen for what, without the keys. */
export const modelsValues = (ctx: Context): Observable<Readonly<Record<string, unknown>>> => ctx.config.values(MODELS_CONFIG)

export const modelsConfig = (ctx: Context): ModelsConfig => readModelsConfig(modelsValues(ctx).getSnapshot())
