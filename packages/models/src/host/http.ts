import { ModelError, originOf, requestBase, type ModelProvider } from '../shared/index.ts'
import type { ProviderSecrets } from './secrets.ts'

type Fetch = typeof globalThis.fetch

/**
 * `fetch` for requests that carry secrets. They go to the address they were
 * given for, not to where that one points. Providers like to repeat a wrong
 * key in what they answer, which people get to read: it is taken out here.
 */
export function guardedFetch(fetch: Fetch, secrets: readonly (string | null | undefined)[]): Fetch {
  return async (input, init) => {
    const response = await fetch(input, { ...init, redirect: 'manual' })
    if (response.ok) return response
    let text = await response.text()
    for (const secret of secrets) if (secret && secret.length > 3) text = text.replaceAll(secret, '•••')
    return new Response(text, { status: response.status, statusText: response.statusText, headers: response.headers })
  }
}

/*
 * What pi has no part in: the list of a provider's models, and embeddings.
 */

function headersFor({ api }: ModelProvider, { key, headers }: ProviderSecrets): Record<string, string> {
  const auth: Record<string, string> = !key
    ? {}
    : api === 'anthropic'
      ? { 'x-api-key': key }
      : api === 'gemini'
        ? { 'x-goog-api-key': key }
        : { authorization: `Bearer ${key}` }
  return {
    accept: 'application/json',
    'user-agent': 'Topos',
    ...(api === 'anthropic' ? { 'anthropic-version': '2023-06-01' } : {}),
    ...auth,
    ...headers,
  }
}

interface JsonRequest {
  fetch: Fetch
  url: string
  body?: unknown
  signal: AbortSignal
}

async function getJson(provider: ModelProvider, secrets: ProviderSecrets, { fetch, url, body, signal }: JsonRequest): Promise<unknown> {
  const fail = (message: string, status?: number) => new ModelError('upstream', message, status)
  let response: Response
  let text: string
  try {
    response = await guardedFetch(fetch, [secrets.key, ...Object.values(secrets.headers)])(url, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { ...headersFor(provider, secrets), ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    })
    text = await response.text()
  } catch (error) {
    signal.throwIfAborted()
    const { message, cause } = error as Error
    throw fail(cause instanceof Error && cause.message ? `${message}: ${cause.message}` : message)
  }
  if (!response.ok) throw fail(`${response.status} ${text.trim().slice(0, 1000) || response.statusText}`.trim(), response.status)
  try {
    return JSON.parse(text)
  } catch {
    throw fail(`${url} did not answer with JSON`)
  }
}

const nameOf = (entry: unknown): string | undefined => {
  if (typeof entry === 'string') return entry
  const { id, slug, name, model } = (entry ?? {}) as Record<string, unknown>
  const found = [id, slug, name, model].find((value) => typeof value === 'string' && value !== '') as string | undefined
  return found?.replace(/^models\//, '')
}

const listIn = (json: unknown): unknown[] => {
  if (Array.isArray(json)) return json
  const { data, models } = (json ?? {}) as { data?: unknown; models?: unknown }
  return Array.isArray(data) ? data : Array.isArray(models) ? models : []
}

function listUrls(provider: ModelProvider, kind: 'chat' | 'embedding'): string[] {
  const base = requestBase(provider)
  if (provider.api === 'gemini') return [`${base}/models?pageSize=1000`]
  if (provider.api === 'anthropic') return [`${base}/v1/models?limit=1000`]
  const bare = base.replace(/\/v1$/, '')
  const plain = base === bare ? [`${base}/models`, `${base}/v1/models`] : [`${base}/models`, `${bare}/models`]
  // OpenRouter lists its embedding models apart
  return kind === 'embedding' ? [`${bare}/v1/embeddings/models`, ...plain] : plain
}

/** The names of the models a provider says it has. */
export async function listModels(
  fetch: Fetch,
  provider: ModelProvider,
  secrets: ProviderSecrets,
  kind: 'chat' | 'embedding',
  signal: AbortSignal,
): Promise<string[]> {
  if (!originOf(provider.baseUrl)) throw new ModelError('upstream', 'not an http address')
  let failure: unknown
  for (const url of listUrls(provider, kind)) {
    try {
      const names = listIn(await getJson(provider, secrets, { fetch, url, signal })).flatMap((entry) => nameOf(entry) ?? [])
      if (names.length > 0) return [...new Set(names)].sort()
    } catch (error) {
      signal.throwIfAborted()
      // the first address is the likeliest one: what it says is what the person should read
      failure ??= error
    }
  }
  throw failure ?? new ModelError('upstream', 'the provider lists no models')
}

/** Where a provider takes OpenAI's embedding requests; `null` when it has no such thing. */
export function embeddingBase(provider: ModelProvider): string | null {
  if (provider.api === 'anthropic' || !originOf(provider.baseUrl)) return null
  // Gemini takes them beside its own protocol
  return provider.api === 'gemini' ? `${requestBase(provider)}/openai` : requestBase(provider)
}

/** The length of the vectors an embedding model makes. */
export async function probeDimension(
  fetch: Fetch,
  provider: ModelProvider,
  secrets: ProviderSecrets,
  model: string,
  signal: AbortSignal,
): Promise<number> {
  const base = embeddingBase(provider)
  if (!base) throw new ModelError('upstream', 'this protocol has no embeddings')
  const openai: ModelProvider = { ...provider, api: 'openai-compatible' }
  const json = await getJson(openai, secrets, { fetch, url: `${base}/embeddings`, body: { model, input: 'test' }, signal })
  const [row] = listIn(json) as { embedding?: unknown }[]
  if (!Array.isArray(row?.embedding) || row.embedding.length === 0)
    throw new ModelError('upstream', 'the provider did not answer with a vector')
  return row.embedding.length
}
