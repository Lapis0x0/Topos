import type { Api, Model, OpenAICompletionsCompat, Provider, ProviderStreams, StreamOptions } from '@earendil-works/pi-ai'
import { anthropicMessagesApi } from '@earendil-works/pi-ai/api/anthropic-messages.lazy'
import { googleGenerativeAIApi } from '@earendil-works/pi-ai/api/google-generative-ai.lazy'
import { openAICompletionsApi } from '@earendil-works/pi-ai/api/openai-completions.lazy'
import { openAIResponsesApi } from '@earendil-works/pi-ai/api/openai-responses.lazy'
import { createProvider } from '@earendil-works/pi-ai/models'
import {
  presetOf,
  requestBase,
  type ApiType,
  type ChatModel,
  type CustomParameter,
  type ModelProvider,
  type ThinkingStyle,
} from '../shared/index.ts'
import { bareName, makersEntry, ownEntry } from './catalog.ts'
import { guardedFetch } from './http.ts'
import type { ProviderSecrets } from './secrets.ts'

const PI_API = {
  'openai-compatible': { id: 'openai-completions', streams: openAICompletionsApi },
  'openai-responses': { id: 'openai-responses', streams: openAIResponsesApi },
  anthropic: { id: 'anthropic-messages', streams: anthropicMessagesApi },
  gemini: { id: 'google-generative-ai', streams: googleGenerativeAIApi },
} satisfies Record<ApiType, { id: Api; streams: () => ProviderStreams }>

/** What a model is taken to hold when nobody knows. */
const CONTEXT_WINDOW = 128_000
/** And to answer with. Only Anthropic's protocol is told: it does not take a request without a limit. */
const MAX_TOKENS = 8192

const host = (baseUrl: string) => {
  try {
    return new URL(baseUrl).host.toLowerCase()
  } catch {
    return ''
  }
}

/** Hosts that switch thinking in a way pi does not tell from their address. */
const HOST_STYLES: Record<string, ThinkingStyle> = {
  'ark.cn-beijing.volces.com': 'deepseek',
  'api.siliconflow.cn': 'qwen',
  'dashscope.aliyuncs.com': 'qwen',
  'dashscope-intl.aliyuncs.com': 'qwen',
}

/** How the makers of open models switch thinking; the servers that run them mostly pass it on. */
function styleOf(model: string): ThinkingStyle {
  const name = bareName(model)
  if (/^(deepseek|kimi|mimo|doubao)/.test(name)) return 'deepseek'
  if (/^(qwen|qwq)/.test(name)) return 'qwen'
  if (/^glm/.test(name)) return 'zai'
  return 'openai'
}

/** Models no list knows, by the names thinking models go by. */
const looksReasoning = (model: string) =>
  /^(gpt-[5-9]|gpt-oss|o\d|claude|gemini-([3-9]|2\.5)|deepseek-(v[4-9]|r\d|flash|reasoner)|qwen3|qwq|glm-([5-9]|4\.[5-9])|kimi-k[2-9]|grok-[4-9]|doubao-seed|mimo)/.test(
    bareName(model),
  )

/** How a server that is not one of pi's own providers wants OpenAI's chat protocol spoken. */
function compatFor(provider: ModelProvider, { model, thinking = 'auto' }: ChatModel): OpenAICompletionsCompat {
  const address = host(provider.baseUrl)
  const style = thinking === 'auto' || thinking === 'none' ? (HOST_STYLES[address] ?? styleOf(model)) : thinking
  return {
    supportsStore: false,
    supportsDeveloperRole: false,
    supportsUsageInStreaming: address !== 'api.mistral.ai',
    // the newer name is OpenAI's own; elsewhere only its models insist on it
    maxTokensField: /^(gpt-[5-9]|o\d)/.test(bareName(model)) ? 'max_completion_tokens' : 'max_tokens',
    thinkingFormat: style as OpenAICompletionsCompat['thinkingFormat'],
    supportsReasoningEffort: style === 'openai' || style === 'deepseek',
  }
}

/** A model of the person's as pi knows models. */
async function toPiModel(provider: ModelProvider, model: ChatModel): Promise<Model<Api>> {
  const api = PI_API[provider.api].id
  const own = await ownEntry(provider, model.model)
  const known = own ?? (await makersEntry(model.model))
  const { thinking = 'auto' } = model
  const reasoning = thinking === 'none' ? false : thinking === 'auto' ? (known?.reasoning ?? looksReasoning(model.model)) : true
  const samplingParams = samplingOf(model)
  const pi: Model<Api> = {
    id: model.model,
    name: model.name || model.model,
    api,
    provider: provider.id,
    baseUrl: requestBase(provider),
    reasoning,
    input: model.input ?? known?.input ?? ['text'],
    cost: own?.cost ?? { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow: model.contextWindow ?? known?.contextWindow ?? CONTEXT_WINDOW,
    maxTokens: model.maxTokens ?? known?.maxTokens ?? MAX_TOKENS,
    thinkingLevelMap: known?.thinkingLevelMap,
    ...(Object.keys(samplingParams).length > 0 ? { samplingParams } : {}),
  }
  if (own?.api === api && thinking === 'auto') {
    pi.compat = own.compat
  } else if (api === 'openai-completions') {
    pi.compat = compatFor(provider, model)
    // without a word for "off" pi says nothing, and the model thinks as much as it likes
    if (pi.thinkingLevelMap?.off === undefined) pi.thinkingLevelMap = { ...pi.thinkingLevelMap, off: 'none' }
  } else if (api === 'anthropic-messages' && known?.api === api) {
    const { forceAdaptiveThinking, supportsTemperature } = (known as Model<'anthropic-messages'>).compat ?? {}
    ;(pi as Model<'anthropic-messages'>).compat = { forceAdaptiveThinking, supportsTemperature }
  }
  return pi
}

function samplingOf({ topP, parameters = [] }: ChatModel): Record<string, unknown> {
  const own = parameters.flatMap((parameter) => {
    const value = parameterValue(parameter)
    return parameter.key.trim() === '' || value === undefined ? [] : [[parameter.key.trim(), value] as const]
  })
  return { ...Object.fromEntries(own), ...(topP === undefined ? {} : { top_p: topP }) }
}

/** The value a parameter's text stands for; nothing when it is not of its type. */
function parameterValue({ type, value }: CustomParameter): unknown {
  switch (type) {
    case 'number': {
      const number = Number(value)
      return value.trim() === '' || Number.isNaN(number) ? undefined : number
    }
    case 'boolean':
      return value.trim().toLowerCase() === 'true'
    case 'json':
      try {
        return JSON.parse(value) as unknown
      } catch {
        return undefined
      }
    default:
      return value
  }
}

/** What each protocol calls the limit on an answer. */
const LIMITS = ['max_tokens', 'max_completion_tokens', 'max_output_tokens']

/** The person's settings in what goes out, for whoever asks through pi: a request here or an agent's turn. */
function withSettings(
  fetch: typeof globalThis.fetch,
  streams: ProviderStreams,
  provider: ModelProvider,
  models: readonly ChatModel[],
): ProviderStreams {
  const adjust = <T extends StreamOptions>(model: Model<Api>, options: T | undefined): T => {
    const settings = models.find((candidate) => candidate.model === model.id)
    const limited = options?.maxTokens !== undefined || settings?.maxTokens !== undefined
    const { onPayload } = options ?? {}
    return {
      ...(options as T),
      temperature: options?.temperature ?? settings?.temperature,
      ...(provider.promptCaching === false ? { cacheRetention: 'none' } : {}),
      fetch: guardedFetch(fetch, [options?.apiKey, ...Object.values(options?.headers ?? {})]),
      onPayload: async (payload, asked) => {
        const sampling = { ...model.samplingParams, ...options?.samplingParams }
        const body = adjustBody(model.api, payload as Record<string, unknown>, sampling, limited)
        return (await onPayload?.(body, asked)) ?? body
      },
    }
  }
  return {
    stream: (model, context, options) => streams.stream(model, context, adjust(model, options)),
    streamSimple: (model, context, options) => streams.streamSimple(model, context, adjust(model, options)),
  }
}

/** pi always names a limit, guessed where the model is not known; and it has sampling parameters for OpenAI's protocols only. */
function adjustBody(api: Api, body: Record<string, unknown>, sampling: Record<string, unknown>, limited: boolean): Record<string, unknown> {
  if (api === 'anthropic-messages') return { ...body, ...sampling }
  if (api === 'google-generative-ai') {
    const { maxOutputTokens, ...config } = body.config as Record<string, unknown>
    const { top_p: topP = config.topP, top_k: topK = config.topK } = sampling
    return { ...body, config: { ...config, ...(limited ? { maxOutputTokens } : {}), topP, topK } }
  }
  return limited ? body : Object.fromEntries(Object.entries(body).filter(([key]) => !LIMITS.includes(key)))
}

/** A provider of the person's for pi. Its key is read when a request is made, from where only this machine has it. */
export async function toPiProvider(
  fetch: typeof globalThis.fetch,
  provider: ModelProvider,
  chatModels: readonly ChatModel[],
  secrets: () => Promise<ProviderSecrets>,
): Promise<Provider> {
  return createProvider({
    id: provider.id,
    name: provider.name,
    baseUrl: requestBase(provider),
    auth: {
      apiKey: {
        name: provider.name,
        // pi's own providers also look in the environment, where the keys are for the person's other programs
        resolve: async () => {
          const { key, headers } = await secrets()
          if (key) return { auth: { apiKey: key, headers } }
          if (Object.keys(headers).length === 0 && !presetOf(provider.preset).keyless) return undefined
          // pi does not send a request without a key. A server that needs none is sent no sign of one.
          return { auth: { apiKey: 'none', headers: { authorization: null, 'x-api-key': null, ...headers } } }
        },
      },
    },
    models: await Promise.all(chatModels.map((model) => toPiModel(provider, model))),
    api: withSettings(fetch, PI_API[provider.api].streams(), provider, chatModels),
  })
}
