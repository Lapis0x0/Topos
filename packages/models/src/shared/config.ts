/** The vault configuration namespace of the models, `.topos/config/models.json`. Keys are never in it (see `host/secrets.ts`). */
export const MODELS_CONFIG = 'models'

/** The protocols a provider can speak. */
export const API_TYPES = ['openai-compatible', 'openai-responses', 'anthropic', 'gemini'] as const
export type ApiType = (typeof API_TYPES)[number]

/** Where models come from: a vendor, a gateway or a server of one's own. */
export interface ModelProvider {
  /** Made once and never changed: the key on the host and every model refer to it. */
  id: string
  name: string
  /** The entry of `PRESETS` it was made from. */
  preset: string
  api: ApiType
  baseUrl: string
  /** Anthropic prompt caching; on unless it says otherwise. */
  promptCaching?: boolean
}

/** How a model is told to think, or not to. `auto` goes by what is known of the model and its provider. */
export const THINKING_STYLES = ['none', 'auto', 'openai', 'deepseek', 'qwen', 'zai', 'openrouter'] as const
export type ThinkingStyle = (typeof THINKING_STYLES)[number]

export type ModelInput = 'text' | 'image'

export const PARAMETER_TYPES = ['text', 'number', 'boolean', 'json'] as const

/** A field added to the request as it is. */
export interface CustomParameter {
  key: string
  value: string
  type: (typeof PARAMETER_TYPES)[number]
}

/** A model, as settings refer to it: the provider's id, and what the provider calls the model. */
export interface ModelRef {
  provider: string
  model: string
}

/** One model of one provider; there are no two of the same `providerId` and `model`. */
export interface ChatModel {
  providerId: string
  /** What the provider calls it. */
  model: string
  name?: string
  /** On unless it says otherwise. */
  enabled?: boolean
  thinking?: ThinkingStyle
  input?: ModelInput[]
  contextWindow?: number
  temperature?: number
  topP?: number
  maxTokens?: number
  parameters?: CustomParameter[]
}

export interface EmbeddingModel {
  providerId: string
  model: string
  name?: string
  dimension: number
}

/** What a model is chosen for. */
export const MODEL_SLOTS = ['chat', 'title', 'writing', 'completion'] as const
export type ModelSlot = (typeof MODEL_SLOTS)[number]

/** Whose model a slot takes until it has its own. */
const FOLLOWS: Partial<Record<ModelSlot, ModelSlot>> = { title: 'chat', writing: 'chat', completion: 'writing' }

export interface ModelsConfig {
  providers: ModelProvider[]
  chatModels: ChatModel[]
  embeddingModels: EmbeddingModel[]
  defaults: Partial<Record<ModelSlot, ModelRef>>
  /** How long a model may take to begin its answer. */
  timeoutSeconds: number
}

export const DEFAULT_TIMEOUT_SECONDS = 60

type Item = Readonly<Record<string, unknown>> | null

const items = <T>(value: unknown, ...strings: (keyof T & string)[]): T[] =>
  Array.isArray(value) ? value.filter((item) => strings.every((key) => typeof (item as Item)?.[key] === 'string')) : []

/** The configuration in the file's values. Items keep whatever fields another version of the app gave them. */
export function readModelsConfig(values: Readonly<Record<string, unknown>>): ModelsConfig {
  const { timeoutSeconds } = values
  return {
    providers: items<ModelProvider>(values.providers, 'id', 'name', 'preset', 'api', 'baseUrl'),
    chatModels: items<ChatModel>(values.chatModels, 'providerId', 'model'),
    embeddingModels: items<EmbeddingModel>(values.embeddingModels, 'providerId', 'model'),
    defaults: (values.defaults as ModelsConfig['defaults'] | undefined) ?? {},
    timeoutSeconds: typeof timeoutSeconds === 'number' && timeoutSeconds > 0 ? timeoutSeconds : DEFAULT_TIMEOUT_SECONDS,
  }
}

export const isEnabled = (model: ChatModel) => model.enabled !== false

export const modelName = (model: ChatModel | EmbeddingModel) => model.name || model.model

export const refOf = ({ providerId, model }: ChatModel | EmbeddingModel): ModelRef => ({ provider: providerId, model })

export const isModel = (ref: ModelRef | undefined) => (model: ChatModel | EmbeddingModel) =>
  model.providerId === ref?.provider && model.model === ref.model

/**
 * The model of a slot: its own, else the one of the slot it follows, else the
 * first there is. A model that is gone or switched off counts as none.
 */
export function modelFor({ chatModels, defaults }: ModelsConfig, slot: ModelSlot): ChatModel | undefined {
  const usable = chatModels.filter(isEnabled)
  for (let at: ModelSlot | undefined = slot; at; at = FOLLOWS[at]) {
    const own = usable.find(isModel(defaults[at]))
    if (own) return own
  }
  return usable[0]
}

/** The client's action that opens where models are set up, for whoever finds that there is none to ask. */
export const OPEN_MODEL_SETTINGS = 'models.settings'
