import type { HostModels } from '@topos/models/host'
import type { EmbeddingChoice } from '../shared/settings.ts'

/** What turns text into vectors. */
export interface Embedder {
  embed(text: string, kind: 'query' | 'document', signal?: AbortSignal): Promise<ArrayLike<number>>
  /** Let go of what it holds while idle (a model in memory). */
  release?(): Promise<void>
}

export class EmbeddingError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message)
    this.name = 'EmbeddingError'
  }
}

/** An OpenAI-compatible `/embeddings` request per text. */
export function apiEmbedder(
  models: () => Pick<HostModels, 'endpoint'> | undefined,
  request: typeof fetch,
  choice: EmbeddingChoice,
): Embedder {
  return {
    async embed(text, _kind, signal) {
      const endpoint = await models()?.endpoint(choice.provider)
      if (!endpoint) throw new EmbeddingError(`The provider "${choice.provider}" is not set up.`, 401)
      const response = await request(`${endpoint.baseUrl.replace(/\/+$/, '')}/embeddings`, {
        method: 'POST',
        signal,
        headers: {
          'content-type': 'application/json',
          ...(endpoint.apiKey ? { authorization: `Bearer ${endpoint.apiKey}` } : {}),
          ...endpoint.headers,
        },
        body: JSON.stringify({ model: choice.model, input: text }),
      })
      if (!response.ok) {
        const detail = (await response.text().catch(() => '')).slice(0, 300)
        throw new EmbeddingError(`Embedding failed: HTTP ${response.status} ${detail}`.trim(), response.status)
      }
      const vector = ((await response.json()) as { data?: { embedding?: unknown }[] }).data?.[0]?.embedding
      if (!Array.isArray(vector) || vector.length === 0) throw new EmbeddingError('The response holds no embedding.')
      return vector as number[]
    },
  }
}
