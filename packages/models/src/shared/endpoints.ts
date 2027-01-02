import type { ModelProvider } from './config.ts'

type Endpoint = Pick<ModelProvider, 'preset' | 'api' | 'baseUrl'>

/** Whose own address is given without the `/v1` its OpenAI interface is under. */
const ADDS_V1 = new Set(['ollama', 'lm-studio', 'morph'])

/** The scheme, host and port a key may be sent to; `null` for an address that is not one. */
export function originOf(baseUrl: string): string | null {
  try {
    const { origin, protocol } = new URL(baseUrl.trim())
    return protocol === 'https:' || protocol === 'http:' ? origin : null
  } catch {
    return null
  }
}

/** The address pi's client of this protocol is given: what it adds to it makes the request's. */
export function requestBase({ preset, api, baseUrl }: Endpoint): string {
  const base = baseUrl.trim().replace(/\/+$/, '')
  switch (api) {
    case 'anthropic': {
      const bare = base.replace(/\/v1$/, '')
      return preset === 'deepseek' && bare === 'https://api.deepseek.com' ? `${bare}/anthropic` : bare
    }
    case 'gemini':
      return `${base.replace(/\/(v1|v1beta|v1alpha1?)$/, '')}/v1beta`
    default:
      return ADDS_V1.has(preset) && !base.endsWith('/v1') ? `${base}/v1` : base
  }
}

/** The address an answer is asked from, shown under the one the person types. */
export function requestUrl(provider: Endpoint): string {
  if (!provider.baseUrl.trim()) return ''
  const base = requestBase(provider)
  switch (provider.api) {
    case 'anthropic':
      return `${base}/v1/messages`
    case 'gemini':
      return `${base}/models/{model}:streamGenerateContent`
    case 'openai-responses':
      return `${base}/responses`
    default:
      return `${base}/chat/completions`
  }
}
