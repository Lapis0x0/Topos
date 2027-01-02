import type { Api, Model } from '@earendil-works/pi-ai'
import { presetOf, originOf, type KnownModel, type ModelProvider } from '../shared/index.ts'

type Catalog = Readonly<Record<string, Model<Api>>>

const catalogOf = (models: unknown) => models as Catalog

/** pi's lists of models, each loaded when first asked for. Spelled out, so that the build finds them. */
const LOADERS: Record<string, () => Promise<Catalog>> = {
  anthropic: async () => catalogOf((await import('@earendil-works/pi-ai/providers/anthropic.models')).ANTHROPIC_MODELS),
  cerebras: async () => catalogOf((await import('@earendil-works/pi-ai/providers/cerebras.models')).CEREBRAS_MODELS),
  deepseek: async () => catalogOf((await import('@earendil-works/pi-ai/providers/deepseek.models')).DEEPSEEK_MODELS),
  fireworks: async () => catalogOf((await import('@earendil-works/pi-ai/providers/fireworks.models')).FIREWORKS_MODELS),
  google: async () => catalogOf((await import('@earendil-works/pi-ai/providers/google.models')).GOOGLE_MODELS),
  groq: async () => catalogOf((await import('@earendil-works/pi-ai/providers/groq.models')).GROQ_MODELS),
  huggingface: async () => catalogOf((await import('@earendil-works/pi-ai/providers/huggingface.models')).HUGGINGFACE_MODELS),
  'kimi-coding': async () => catalogOf((await import('@earendil-works/pi-ai/providers/kimi-coding.models')).KIMI_CODING_MODELS),
  'minimax-cn': async () => catalogOf((await import('@earendil-works/pi-ai/providers/minimax-cn.models')).MINIMAX_CN_MODELS),
  mistral: async () => catalogOf((await import('@earendil-works/pi-ai/providers/mistral.models')).MISTRAL_MODELS),
  'moonshotai-cn': async () => catalogOf((await import('@earendil-works/pi-ai/providers/moonshotai-cn.models')).MOONSHOTAI_CN_MODELS),
  nvidia: async () => catalogOf((await import('@earendil-works/pi-ai/providers/nvidia.models')).NVIDIA_MODELS),
  openai: async () => catalogOf((await import('@earendil-works/pi-ai/providers/openai.models')).OPENAI_MODELS),
  openrouter: async () => catalogOf((await import('@earendil-works/pi-ai/providers/openrouter.models')).OPENROUTER_MODELS),
  'qwen-token-plan-cn': async () =>
    catalogOf((await import('@earendil-works/pi-ai/providers/qwen-token-plan-cn.models')).QWEN_TOKEN_PLAN_CN_MODELS),
  together: async () => catalogOf((await import('@earendil-works/pi-ai/providers/together.models')).TOGETHER_MODELS),
  'vercel-ai-gateway': async () =>
    catalogOf((await import('@earendil-works/pi-ai/providers/vercel-ai-gateway.models')).VERCEL_AI_GATEWAY_MODELS),
  xai: async () => catalogOf((await import('@earendil-works/pi-ai/providers/xai.models')).XAI_MODELS),
  xiaomi: async () => catalogOf((await import('@earendil-works/pi-ai/providers/xiaomi.models')).XIAOMI_MODELS),
  'zai-coding-cn': async () => catalogOf((await import('@earendil-works/pi-ai/providers/zai-coding-cn.models')).ZAI_CODING_CN_MODELS),
}

/** pi's name for the provider, while it is asked at its own address and not through someone else's. */
function officialCatalog({ preset: id, baseUrl }: ModelProvider): string | undefined {
  const preset = presetOf(id)
  return preset.catalog && originOf(preset.baseUrl) === originOf(baseUrl) ? preset.catalog : undefined
}

/** Who makes a model, by how its name begins: a gateway serves it under the same name, often after a prefix. */
const MAKERS: readonly [RegExp, string][] = [
  [/^(gpt|chatgpt|o\d|codex)/, 'openai'],
  [/^claude/, 'anthropic'],
  [/^(gemini|gemma)/, 'google'],
  [/^deepseek/, 'deepseek'],
  [/^grok/, 'xai'],
  [/^kimi/, 'moonshotai-cn'],
  [/^glm/, 'zai-coding-cn'],
  [/^qwen/, 'qwen-token-plan-cn'],
  [/^mimo/, 'xiaomi'],
  [/^minimax/, 'minimax-cn'],
  [/^(mistral|ministral|codestral|magistral|devstral)/, 'mistral'],
]

/** A model's own name: without the gateway's prefix, in lower case. */
export const bareName = (model: string) => model.slice(model.lastIndexOf('/') + 1).toLowerCase()

const load = (catalog: string) => LOADERS[catalog]?.()

/** The entry for a model in the list of the provider itself: everything in it holds for the request. */
export async function ownEntry(provider: ModelProvider, model: string): Promise<Model<Api> | undefined> {
  const catalog = officialCatalog(provider)
  return catalog ? (await load(catalog))?.[model] : undefined
}

/** The entry for the same model at its maker. What the model can do holds anywhere; how it is asked does not. */
export async function makersEntry(model: string): Promise<Model<Api> | undefined> {
  const name = bareName(model)
  const maker = MAKERS.find(([pattern]) => pattern.test(name))?.[1]
  if (!maker) return undefined
  const models = await load(maker)
  return Object.values(models ?? {}).find((entry) => bareName(entry.id) === name)
}

/** What to fill the form of a new model with. */
export async function describeModel(provider: ModelProvider, model: string): Promise<KnownModel> {
  const entry = (await ownEntry(provider, model)) ?? (await makersEntry(model)) ?? (await listedEntry(model))
  if (!entry) return {}
  return { reasoning: entry.reasoning, input: entry.input, contextWindow: entry.contextWindow }
}

/** OpenRouter lists nearly every model there is. Too long a list to look through at each request. */
async function listedEntry(model: string): Promise<Model<Api> | undefined> {
  const name = bareName(model)
  return name ? Object.values((await load('openrouter')) ?? {}).find((entry) => bareName(entry.id) === name) : undefined
}

export async function catalogModels(provider: ModelProvider): Promise<string[]> {
  const catalog = officialCatalog(provider)
  return catalog ? Object.keys((await load(catalog)) ?? {}) : []
}
