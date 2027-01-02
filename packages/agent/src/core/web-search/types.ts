/** Where `web_search` asks. `apiKey` and `password` never leave the host (see `KEPT_SECRET`). */
export type WebSearchProvider = { id: string; name: string } & (
  | { type: 'tavily'; apiKey: string; depth: 'basic' | 'advanced'; scrapes: boolean }
  | { type: 'jina'; apiKey: string; searchUrl: string; scrapeUrl: string; scrapes: boolean }
  | { type: 'searxng'; baseUrl: string; language: string; engines: string[]; username: string; password: string }
  | { type: 'bing' }
  | { type: 'gemini-grounding'; apiKey: string; model: string; baseUrl: string; systemPrompt: string }
  | { type: 'grok'; apiKey: string; model: string; baseUrl: string; systemPrompt: string; searchesX: boolean }
  | {
      type: 'zhipu'
      apiKey: string
      engine: (typeof ZHIPU_ENGINES)[number]
      contentSize: 'medium' | 'high'
      recency: (typeof ZHIPU_RECENCIES)[number]
      domain: string
    }
  | { type: 'exa'; apiKey: string }
  | { type: 'anysearch'; apiKey: string }
  | { type: 'deepseek'; apiKey: string; scrapes: boolean }
)

export type WebSearchProviderType = WebSearchProvider['type']
export type ProviderOf<T extends WebSearchProviderType> = Extract<WebSearchProvider, { type: T }>

export const ZHIPU_ENGINES = ['search_std', 'search_pro', 'search_pro_sogou', 'search_pro_quark'] as const
export const ZHIPU_RECENCIES = ['noLimit', 'oneDay', 'oneWeek', 'oneMonth', 'oneYear'] as const

export interface WebSearchSettings {
  providers: WebSearchProvider[]
  /** The first one when left out. */
  defaultProviderId?: string
  /** How many results the model gets. */
  resultSize: number
  searchTimeoutMs: number
  scrapeTimeoutMs: number
}

export const DEFAULT_WEB_SEARCH: WebSearchSettings = {
  providers: [],
  resultSize: 10,
  searchTimeoutMs: 120_000,
  scrapeTimeoutMs: 20_000,
}

type Fresh = { [T in WebSearchProviderType]: Omit<ProviderOf<T>, 'id' | 'type'> }

/** Each kind of provider as it is when it is added. */
const FRESH: Fresh = {
  tavily: { name: 'Tavily', apiKey: '', depth: 'advanced', scrapes: true },
  jina: { name: 'Jina', apiKey: '', searchUrl: 'https://s.jina.ai/', scrapeUrl: 'https://r.jina.ai/', scrapes: true },
  searxng: { name: 'SearXNG', baseUrl: '', language: 'auto', engines: [], username: '', password: '' },
  bing: { name: 'Bing' },
  'gemini-grounding': {
    name: 'Gemini Grounding',
    apiKey: '',
    model: 'gemini-2.5-flash',
    baseUrl: 'https://generativelanguage.googleapis.com',
    systemPrompt: 'You are a search engine. Return concise factual answers with citations.',
  },
  grok: {
    name: 'Grok',
    apiKey: '',
    model: 'x-ai/grok-4.1-fast',
    baseUrl: 'https://openrouter.ai/api/v1/responses',
    systemPrompt:
      "You are a helpful search assistant. Search the web to find accurate and up-to-date information for the user's query. Provide a comprehensive answer with citations.",
    searchesX: false,
  },
  zhipu: { name: 'Zhipu', apiKey: '', engine: 'search_pro', contentSize: 'medium', recency: 'noLimit', domain: '' },
  exa: { name: 'Exa', apiKey: '' },
  anysearch: { name: 'AnySearch', apiKey: '' },
  deepseek: { name: 'DeepSeek', apiKey: '', scrapes: true },
}

export const WEB_SEARCH_PROVIDER_TYPES = Object.keys(FRESH) as WebSearchProviderType[]

export const newWebSearchProvider = (type: WebSearchProviderType, id: string): WebSearchProvider =>
  ({ id, type, ...FRESH[type] }) as WebSearchProvider

export const activeProvider = ({ providers, defaultProviderId }: WebSearchSettings): WebSearchProvider | undefined =>
  providers.find(({ id }) => id === defaultProviderId) ?? providers[0]
