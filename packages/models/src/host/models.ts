import type { Api, Model, SimpleStreamOptions, ThinkingLevel } from '@earendil-works/pi-ai'
import { createModels, getSupportedThinkingLevels, type Models as PiModels } from '@earendil-works/pi-ai/models'
import { Service, type Context } from '@topos/cordis'
import type {} from '@topos/core/host'
import {
  modelFor,
  ModelError,
  Models,
  MODELS_CONFIG,
  readModelsConfig,
  refOf,
  type ModelProvider,
  type ModelRef,
  type ModelsConfig,
  type ModelSlot,
  type Reasoning,
  type TextRequest,
} from '../shared/index.ts'
import { embeddingBase, probeDimension } from './http.ts'
import { toPiProvider } from './pi.ts'
import { Secrets } from './secrets.ts'

const CONFIG_PATH = `.topos/config/${MODELS_CONFIG}.json`

export interface ModelsHostConfig {
  /** The vault's folder, absolute. */
  vault: string
  /** Where this machine keeps what does not belong in a vault, absolute. */
  data: string
}

/**
 * Parameters a single request takes from the model's own settings. Others
 * switch on searching, thinking and the like, which a completion must do without.
 */
const SINGLE_REQUEST_PARAMETERS = new Set([
  'top_p',
  'top_k',
  'frequency_penalty',
  'presence_penalty',
  'repetition_penalty',
  'stop',
  'stop_sequences',
  'seed',
  'response_format',
  'logit_bias',
  'user',
])

/** The models on the host: the settings of the vault, the keys of this machine, and pi to ask with. */
/** What the provider says, out of the JSON it says it in: `400: {"message":"no such model"}`. */
function wordsIn(message: string): string {
  const start = message.indexOf('{')
  if (start < 0) return message
  try {
    const body = JSON.parse(message.slice(start)) as { message?: unknown; error?: { message?: unknown } }
    const words = body.error?.message ?? body.message
    return typeof words === 'string' && words ? words : message
  } catch {
    return message
  }
}

export class HostModels extends Models {
  static inject = ['fs', 'net']

  /** The person's providers and models for pi, keys included. A provider has its id here as in the settings. */
  readonly pi: PiModels
  readonly secrets: Secrets
  private readonly providers = createModels({ identity: { userAgent: { custom: 'Topos' } } })
  private config: ModelsConfig = readModelsConfig({})
  /** The last reading of the settings; a request waits for the one under way. */
  private reading: Promise<void> = Promise.resolve()
  /** Aborted when the plugin goes. */
  private readonly life = new AbortController()

  constructor(ctx: Context, config: ModelsHostConfig) {
    super(ctx)
    this.pi = this.providers
    this.secrets = new Secrets(config.data, config.vault)
  }

  async *[Service.init]() {
    this.ctx.on('fs/changed', (changes) => {
      if (changes.some(({ path }) => path === CONFIG_PATH)) this.reading = this.reading.then(() => this.read())
    })
    yield () => this.life.abort(new DOMException('the host is stopping', 'AbortError'))
    await (this.reading = this.read())
  }

  resolve(slot: ModelSlot): ModelRef | null {
    const model = modelFor(this.config, slot)
    return model ? refOf(model) : null
  }

  async *stream(request: TextRequest): AsyncGenerator<string> {
    for await (const { type, text } of this.ask(request)) if (type === 'text') yield text
  }

  /** As `stream`, with what the model thinks told apart from what it says. */
  async *ask(request: TextRequest, timeoutMs?: number): AsyncGenerator<{ type: 'text' | 'thinking'; text: string }> {
    request.signal?.throwIfAborted()
    const stop = new AbortController()
    const signal = this.signal(stop.signal, request.signal)
    await this.reading
    const model = this.find(request.model)
    if (!(await this.pi.checkAuth(model.provider))) throw new ModelError('no-key', 'the provider of this model has no key on this machine')
    const limit = timeoutMs ?? this.config.timeoutSeconds * 1000
    const timer = setTimeout(() => stop.abort(new ModelError('timeout', `nothing came within ${Math.round(limit / 1000)} seconds`)), limit)
    let status: number | undefined
    try {
      const events = this.pi.streamSimple(
        // a word about thinking goes only to a model said to think: without it the choice is the model's own
        request.reasoning === 'auto' ? { ...model, reasoning: false } : model,
        {
          systemPrompt: request.system || undefined,
          messages: request.messages.map(({ role, content }) =>
            role === 'user' ? { role, content, timestamp: 0 } : { ...ANSWER, api: model.api, content: [{ type: 'text', text: content }] },
          ),
        },
        { ...optionsFor(model, request), signal, onResponse: (response) => void (status = response.status) },
      )
      for await (const event of events) {
        if (event.type === 'text_delta' || event.type === 'thinking_delta') {
          clearTimeout(timer)
          yield { type: event.type === 'text_delta' ? 'text' : 'thinking', text: event.delta }
        } else if (event.type === 'error') {
          signal.throwIfAborted()
          throw new ModelError('upstream', wordsIn(event.error.errorMessage ?? 'the request failed'), status)
        }
      }
    } finally {
      clearTimeout(timer)
      // also when the one who asked stops reading: nobody pays for an answer nobody wants
      stop.abort()
    }
  }

  /** Where the embedding requests of a provider go, and with what; `null` when it takes none. */
  async endpoint(providerId: string): Promise<{ baseUrl: string; apiKey?: string; headers?: Record<string, string> } | null> {
    await this.reading
    const provider = this.config.providers.find(({ id }) => id === providerId)
    const baseUrl = provider && embeddingBase(provider)
    if (!baseUrl) return null
    const { key, headers } = await this.secrets.read(provider.id, provider.baseUrl)
    return { baseUrl, ...(key ? { apiKey: key } : {}), headers }
  }

  async dimension({ provider: id, model }: ModelRef, signal?: AbortSignal): Promise<number> {
    const provider = await this.provider(id)
    const timeout = AbortSignal.timeout(this.config.timeoutSeconds * 1000)
    try {
      return await probeDimension(
        this.ctx.net.fetch,
        provider,
        await this.secrets.read(id, provider.baseUrl),
        model,
        this.signal(timeout, signal),
      )
    } catch (error) {
      if (timeout.aborted && !signal?.aborted) throw new ModelError('timeout', `nothing came within ${this.config.timeoutSeconds} seconds`)
      throw error
    }
  }

  async provider(id: string): Promise<ModelProvider> {
    await this.reading
    const provider = this.config.providers.find((candidate) => candidate.id === id)
    if (!provider) throw new ModelError('no-model', `no provider ${id}`)
    return provider
  }

  private signal(...signals: (AbortSignal | undefined)[]): AbortSignal {
    return AbortSignal.any([this.life.signal, ...signals.filter((signal) => signal !== undefined)])
  }

  private find(which: TextRequest['model']): Model<Api> {
    const ref = typeof which === 'string' ? this.resolve(which) : which
    const model = ref && this.pi.getModel(ref.provider, ref.model)
    if (!model) throw new ModelError('no-model', 'no model is set up for this')
    return model
  }

  private async read(): Promise<void> {
    try {
      const { fs, net } = this.ctx
      const text = (await fs.stat(CONFIG_PATH)) ? new TextDecoder().decode(await fs.read(CONFIG_PATH)) : '{}'
      const config = readModelsConfig(JSON.parse(text) as Record<string, unknown>)
      const providers = await Promise.all(
        config.providers.map((provider) =>
          toPiProvider(
            net.fetch,
            provider,
            config.chatModels.filter(({ providerId }) => providerId === provider.id),
            () => this.secrets.read(provider.id, provider.baseUrl),
          ),
        ),
      )
      this.config = config
      this.providers.clearProviders()
      for (const provider of providers) this.providers.setProvider(provider)
    } catch (error) {
      this.ctx.logger('models').warn('kept the models there were: %s', error)
    }
  }
}

const NO_USAGE = {
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  totalTokens: 0,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
}

/** What pi wants to know of an earlier answer, of which there is only the text. */
const ANSWER = { role: 'assistant' as const, provider: '', model: '', usage: NO_USAGE, stopReason: 'stop' as const, timestamp: 0 }

function optionsFor(model: Model<Api>, { reasoning = 'off', maxTokens, temperature, topP }: TextRequest): SimpleStreamOptions {
  const heavy = Object.keys(model.samplingParams ?? {}).filter((key) => !SINGLE_REQUEST_PARAMETERS.has(key.toLowerCase()))
  return {
    reasoning: reasoningFor(model, reasoning),
    maxTokens,
    temperature,
    samplingParams: { ...Object.fromEntries(heavy.map((key) => [key, undefined])), ...(topP === undefined ? {} : { top_p: topP }) },
  }
}

/** pi's word for a level: none at all for "off", and the lowest there is for a model that cannot stop thinking. */
function reasoningFor(model: Model<Api>, level: Reasoning): ThinkingLevel | undefined {
  if (level === 'auto') return undefined
  if (level !== 'off') return level
  // pi itself turns Gemini down as far as it goes
  if (!model.reasoning || model.api === 'google-generative-ai') return undefined
  const levels = getSupportedThinkingLevels(model)
  return levels.includes('off') ? undefined : (levels[0] as ThinkingLevel | undefined)
}
