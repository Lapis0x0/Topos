import { DEFAULT_LOCAL_EMBEDDING_ENDPOINT, LOCAL_EMBEDDING_PROVIDER } from '../domain/catalog.ts'
import type { KnowledgeBase } from '../domain/types.ts'

/** The `ctx.config` namespace: `.topos/config/knowledge.json`. */
export const KNOWLEDGE_CONFIG = 'knowledge'
export const KNOWLEDGE_CONFIG_PATH = '.topos/config/knowledge.json'

/** Which model makes the vectors: a model of a provider, or `local` and a catalog id. */
export interface EmbeddingChoice {
  provider: string
  model: string
  /** For a provider's model that can shorten its vectors. */
  dimensions?: number
}

export interface KnowledgeSettingsValues {
  /** Whether knowledge bases are indexed and kept up to date. */
  enabled: boolean
  knowledgeBases: KnowledgeBase[]
  embedding: EmbeddingChoice | null
  chunkSize: number
  minSimilarity: number
  /** Results per search. */
  limit: number
  /** Embedding requests at a time. */
  concurrency: number
  indexPdf: boolean
  autoUpdate: boolean
  /** Where local models are downloaded from. */
  localEndpoint: string
  localDevice: 'cpu' | 'gpu'
  /** What similar notes searches; absent: every knowledge base. */
  similarNotesKnowledgeBaseIds?: string[]
}

export const DEFAULT_SETTINGS: KnowledgeSettingsValues = {
  enabled: false,
  knowledgeBases: [],
  embedding: null,
  chunkSize: 1000,
  minSimilarity: 0,
  limit: 10,
  concurrency: 10,
  indexPdf: true,
  autoUpdate: true,
  localEndpoint: DEFAULT_LOCAL_EMBEDDING_ENDPOINT,
  localDevice: 'cpu',
}

const strings = (value: unknown) => (Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [])

/** The stored values over the defaults; what is not well formed is dropped. */
export function readSettings(stored: unknown): KnowledgeSettingsValues {
  const values = (typeof stored === 'object' && stored !== null ? stored : {}) as Record<string, unknown>
  const pick = <K extends keyof KnowledgeSettingsValues>(key: K): KnowledgeSettingsValues[K] =>
    typeof values[key] === typeof DEFAULT_SETTINGS[key] ? (values[key] as KnowledgeSettingsValues[K]) : DEFAULT_SETTINGS[key]
  const names = new Set<string>()
  const knowledgeBases = (Array.isArray(values.knowledgeBases) ? values.knowledgeBases : []).flatMap((item: unknown) => {
    const base = item as Partial<KnowledgeBase> | null
    // a base is named to the model, so two of one name cannot be told apart
    const name = typeof base?.name === 'string' ? base.name.trim() : ''
    if (typeof base?.id !== 'string' || !/^[\w-]+$/.test(base.id) || !name || names.has(name.toLowerCase())) return []
    names.add(name.toLowerCase())
    return [
      {
        id: base.id,
        name,
        description: typeof base.description === 'string' ? base.description : '',
        include: strings(base.include),
        exclude: strings(base.exclude),
      },
    ]
  })
  const embedding = values.embedding as Partial<EmbeddingChoice> | null | undefined
  return {
    enabled: pick('enabled'),
    knowledgeBases,
    embedding:
      embedding && typeof embedding.provider === 'string' && typeof embedding.model === 'string' && embedding.model
        ? {
            provider: embedding.provider,
            model: embedding.model,
            ...(typeof embedding.dimensions === 'number' && embedding.dimensions > 0 ? { dimensions: embedding.dimensions } : {}),
          }
        : null,
    chunkSize: Math.max(100, pick('chunkSize')),
    minSimilarity: pick('minSimilarity'),
    limit: Math.max(1, pick('limit')),
    concurrency: Math.min(24, Math.max(1, Math.floor(pick('concurrency')))),
    indexPdf: pick('indexPdf'),
    autoUpdate: pick('autoUpdate'),
    localEndpoint: pick('localEndpoint').replace(/\/+$/, '') || DEFAULT_LOCAL_EMBEDDING_ENDPOINT,
    localDevice: values.localDevice === 'gpu' ? 'gpu' : 'cpu',
    ...(Array.isArray(values.similarNotesKnowledgeBaseIds)
      ? { similarNotesKnowledgeBaseIds: strings(values.similarNotesKnowledgeBaseIds) }
      : {}),
  }
}

export const isLocalEmbedding = (choice: EmbeddingChoice | null) => choice?.provider === LOCAL_EMBEDDING_PROVIDER

/** Names the index a choice of model makes: vectors of different models never share one. */
export function embeddingKey({ provider, model, dimensions }: EmbeddingChoice): string {
  return `${provider}_${model}${dimensions ? `_${dimensions}` : ''}`.replace(/[^\w.-]+/g, '-')
}

export const isEmbeddingReady = ({ embedding }: KnowledgeSettingsValues) => embedding !== null
