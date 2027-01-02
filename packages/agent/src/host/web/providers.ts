import { htmlToMarkdown } from '../../platform/html-to-markdown.ts'
import type { ProviderOf, WebSearchProvider, WebSearchProviderType, WebSearchSettings } from '../../core/web-search/types.ts'
import type { WebPage } from './page.ts'

export interface WebResult {
  title: string
  url: string
  text: string
}

export interface WebAnswer {
  answer?: string
  items: WebResult[]
}

export interface WebQuery {
  query: string
  topic?: string
  count: number
  signal: AbortSignal
  fetch: Fetch
}

type Fetch = typeof globalThis.fetch

interface Service<T extends WebSearchProviderType> {
  search(provider: ProviderOf<T>, query: WebQuery): Promise<WebAnswer>
  scrape?(provider: ProviderOf<T>, url: string, signal: AbortSignal, fetch: Fetch): Promise<WebPage>
}

type Found = {
  title?: string | null
  url?: string
  link?: string
  content?: string
  description?: string
  snippet?: string
  summary?: string
}

const item = ({ title, url = '' }: { title?: string | null; url?: string }, text: string | undefined): WebResult => ({
  title: title || url,
  url,
  text: text ?? '',
})

async function request(fetch: Fetch, url: string, init: RequestInit, signal: AbortSignal): Promise<string> {
  const response = await fetch(url, { ...init, signal })
  const text = await response.text()
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${text.slice(0, 500)}`)
  return text
}

const post = async <T>(fetch: Fetch, url: string, headers: Record<string, string>, body: unknown, signal: AbortSignal): Promise<T> =>
  JSON.parse(
    await request(
      fetch,
      url,
      { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), redirect: 'error' },
      signal,
    ),
  ) as T

const bearer = (key: string) => ({ authorization: `Bearer ${key}` })
const trimSlashes = (url: string) => url.trim().replace(/\/+$/, '')

/** The pages an answer cites, each once. */
function cited(pages: { url?: string; title?: string }[]): WebResult[] {
  const byUrl = new Map(pages.flatMap((page) => (page.url ? [[page.url, item(page, '')]] : [])))
  return [...byUrl.values()]
}

const SERVICES: { [T in WebSearchProviderType]: Service<T> } = {
  tavily: {
    async search({ apiKey, depth }, { query, topic, count, signal, fetch }) {
      const body = { query, max_results: Math.min(count, 20), search_depth: depth, include_answer: 'advanced' }
      const { answer, results = [] } = await post<{ answer?: string | null; results?: Found[] }>(
        fetch,
        'https://api.tavily.com/search',
        bearer(apiKey),
        { ...body, ...(topic && topic !== 'general' ? { topic } : {}) },
        signal,
      )
      return { ...(answer ? { answer } : {}), items: results.map((found) => item(found, found.content)) }
    },
    async scrape({ apiKey }, url, signal, fetch) {
      type Extract = { results?: { url?: string; raw_content?: string; title?: string | null }[] }
      const { results } = await post<Extract>(fetch, 'https://api.tavily.com/extract', bearer(apiKey), { urls: [url] }, signal)
      const page = results?.[0]
      return { url: page?.url ?? url, ...(page?.title ? { title: page.title } : {}), content: page?.raw_content ?? '' }
    },
  },

  jina: {
    async search({ apiKey, searchUrl }, { query, signal, fetch }) {
      const headers = { ...bearer(apiKey), accept: 'application/json', 'x-retain-images': 'none' }
      const found = JSON.parse(await request(fetch, `${trimSlashes(searchUrl)}/${encodeURIComponent(query)}`, { headers }, signal)) as
        Found[] | { data?: Found[] }
      const items = Array.isArray(found) ? found : (found.data ?? [])
      return { items: items.map((one) => item(one, one.content ?? one.description)) }
    },
    async scrape({ apiKey, scrapeUrl }, url, signal, fetch) {
      const headers = { ...bearer(apiKey), 'x-return-format': 'markdown' }
      return { url, content: await request(fetch, `${trimSlashes(scrapeUrl)}/${url}`, { headers }, signal) }
    },
  },

  searxng: {
    async search({ baseUrl, language, engines, username, password }, { query, signal, fetch }) {
      const params = new URLSearchParams({ q: query, format: 'json' })
      if (language && language !== 'auto') params.set('language', language)
      if (engines.length) params.set('engines', engines.join(','))
      const auth = username ? { authorization: `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}` } : undefined
      const text = await request(
        fetch,
        `${trimSlashes(baseUrl)}/search?${params}`,
        { headers: { accept: 'application/json', ...auth } },
        signal,
      )
      const { results = [] } = JSON.parse(text) as { results?: Found[] }
      return { items: results.map((found) => item(found, found.content)) }
    },
  },

  bing: {
    async search(_, { query, signal, fetch }) {
      const html = await request(
        fetch,
        `https://www.bing.com/search?q=${encodeURIComponent(query)}`,
        {
          // it answers what is not a browser with an empty page
          headers: {
            'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
            'accept-language': 'en-US,en;q=0.9',
          },
        },
        signal,
      )
      const items = readBing(html)
      if (items.length === 0) throw new Error('Bing gave no results that can be read. It may be limiting requests.')
      return { items }
    },
  },

  'gemini-grounding': {
    async search({ apiKey, model, baseUrl, systemPrompt }, { query, signal, fetch }) {
      type Answer = {
        candidates?: {
          content?: { parts?: { text?: string }[] }
          groundingMetadata?: { groundingChunks?: { web?: { uri?: string; title?: string } }[] }
        }[]
      }
      const { candidates } = await post<Answer>(
        fetch,
        `${trimSlashes(baseUrl)}/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        { 'x-goog-api-key': apiKey },
        {
          contents: [{ role: 'user', parts: [{ text: query }] }],
          tools: [{ google_search: {} }],
          ...(systemPrompt.trim() ? { systemInstruction: { parts: [{ text: systemPrompt.trim() }] } } : {}),
        },
        signal,
      )
      const answer = (candidates?.[0]?.content?.parts ?? [])
        .map(({ text = '' }) => text)
        .join('')
        .trim()
      const chunks = candidates?.[0]?.groundingMetadata?.groundingChunks ?? []
      return { ...(answer ? { answer } : {}), items: cited(chunks.map(({ web }) => ({ url: web?.uri, title: web?.title }))) }
    },
  },

  grok: {
    async search({ apiKey, model, baseUrl, systemPrompt, searchesX }, { query, signal, fetch }) {
      type Content = { type?: string; text?: string; annotations?: { type?: string; url?: string; title?: string }[] }
      type Answer = { output?: { type?: string; role?: string; content?: Content[] }[] }
      // gateways refuse what only xAI itself has
      const xai = /(^|\.)x\.ai$/i.test(new URL(baseUrl).hostname)
      const { output } = await post<Answer>(
        fetch,
        baseUrl,
        bearer(apiKey),
        {
          model,
          input: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: query },
          ],
          tools: [{ type: 'web_search' }, ...(searchesX && xai ? [{ type: 'x_search' }] : [])],
          store: false,
        },
        signal,
      )
      const message = output?.find(({ type, role }) => type === 'message' && role === 'assistant')
      const content = message?.content?.find(({ type }) => type === 'output_text')
      const answer = content?.text?.trim()
      return { ...(answer ? { answer } : {}), items: cited((content?.annotations ?? []).filter(({ type }) => type === 'url_citation')) }
    },
  },

  zhipu: {
    async search({ apiKey, engine, contentSize, recency, domain }, { query, count, signal, fetch }) {
      if ([...query].length > 70) throw new Error('This search takes 70 characters at most. Use a shorter query.')
      type Answer = { search_result?: Found[]; error?: { message?: string } }
      const { search_result: results = [], error } = await post<Answer>(
        fetch,
        'https://open.bigmodel.cn/api/paas/v4/web_search',
        bearer(apiKey),
        {
          search_query: query,
          search_engine: engine,
          search_intent: false,
          // this one only takes whole tens
          count: engine === 'search_pro_sogou' ? Math.min(50, Math.ceil(count / 10) * 10) : count,
          content_size: contentSize,
          ...(recency === 'noLimit' ? {} : { search_recency_filter: recency }),
          ...(domain.trim() && engine !== 'search_pro_quark' ? { search_domain_filter: domain.trim() } : {}),
        },
        signal,
      )
      if (error) throw new Error(error.message ?? 'The search failed.')
      return { items: results.map(({ title, link, content }) => item({ title, url: link }, content)) }
    },
  },

  exa: {
    async search({ apiKey }, { query, topic, count, signal, fetch }) {
      const { results = [] } = await post<{ results?: (Found & { text?: string })[] }>(
        fetch,
        'https://api.exa.ai/search',
        { 'x-api-key': apiKey },
        {
          query,
          type: 'auto',
          numResults: count,
          contents: { text: { maxCharacters: 2000 } },
          ...(topic === 'news' ? { category: 'news' } : {}),
        },
        signal,
      )
      return { items: results.map((found) => item(found, found.text)) }
    },
  },

  anysearch: {
    async search({ apiKey }, { query, count, signal, fetch }) {
      type Answer = { code?: number; message?: string; data?: { results?: Found[] } }
      // without a key it answers too, only less often
      const { code, message, data } = await post<Answer>(
        fetch,
        'https://api.anysearch.com/v1/search',
        apiKey ? bearer(apiKey) : {},
        { query, max_results: Math.min(count, 20) },
        signal,
      )
      if (code !== 0) throw new Error(message ?? `code ${code}`)
      return { items: (data?.results ?? []).map((found) => item(found, (found.content ?? found.snippet)?.slice(0, 2000))) }
    },
  },

  deepseek: {
    async search({ apiKey }, { query, count, signal, fetch }) {
      const { results = [] } = await post<{ results?: Found[] }>(
        fetch,
        'https://api.deepseek.com/v1/tools/search',
        bearer(apiKey),
        { query, count },
        signal,
      )
      return { items: results.map((found) => item(found, found.summary || found.snippet)) }
    },
    async scrape({ apiKey }, url, signal, fetch) {
      const page = await post<{ title?: string; content?: string }>(
        fetch,
        'https://api.deepseek.com/v1/tools/fetch',
        bearer(apiKey),
        { url },
        signal,
      )
      return { url, ...(page.title ? { title: page.title } : {}), content: page.content ?? '' }
    },
  },
}

/** The kinds that answer without a key. */
export const KEYLESS: readonly WebSearchProviderType[] = ['bing', 'anysearch', 'searxng']

export function readBing(html: string): WebResult[] {
  return html
    .split(/<li class="b_algo/)
    .slice(1)
    .flatMap((entry) => {
      const [, url, title] = /<h2[^>]*>\s*<a[^>]*\shref="([^"]+)"[^>]*>([\s\S]*?)<\/a>/.exec(entry) ?? []
      if (!url || !title) return []
      const text = /<p[^>]*>([\s\S]*?)<\/p>/.exec(entry)?.[1] ?? ''
      return [{ title: plain(title), url: url.replaceAll('&amp;', '&'), text: plain(text) }]
    })
}

const plain = (html: string) => htmlToMarkdown(html.replace(/<[^>]+>/g, '')).trim()

const serviceOf = (provider: WebSearchProvider) => SERVICES[provider.type] as Service<WebSearchProviderType>

/** Providers repeat the key they were given in what they say about it. */
const keepingKey = <T>(provider: WebSearchProvider, work: Promise<T>): Promise<T> =>
  work.catch((error: Error) => {
    const key = 'apiKey' in provider ? provider.apiKey : ''
    const message = [error.message, (error.cause as Error | undefined)?.message].filter(Boolean).join(': ')
    throw new Error(`${provider.name}: ${key ? message.replaceAll(key, '…') : message}`)
  })

export async function searchWeb(
  provider: WebSearchProvider,
  settings: WebSearchSettings,
  { query, topic, signal, fetch }: { query: string; topic?: string; signal: AbortSignal; fetch: Fetch },
): Promise<WebAnswer> {
  if ('apiKey' in provider && !provider.apiKey && !KEYLESS.includes(provider.type))
    throw new Error(`${provider.name}: there is no API key.`)
  const count = settings.resultSize
  const limited = AbortSignal.any([signal, AbortSignal.timeout(settings.searchTimeoutMs)])
  const { items, ...rest } = await keepingKey(
    provider,
    serviceOf(provider).search(provider, { query, count, signal: limited, fetch, ...(topic ? { topic } : {}) }),
  )
  return { ...rest, items: items.slice(0, count) }
}

/** The page as the provider reads it; `null` when it does not, or is not to. */
export async function scrapeWith(
  provider: WebSearchProvider | undefined,
  url: string,
  signal: AbortSignal,
  fetch: Fetch,
): Promise<WebPage | null> {
  if (!provider || !('scrapes' in provider) || !provider.scrapes || !provider.apiKey) return null
  return keepingKey(provider, serviceOf(provider).scrape!(provider, url, signal, fetch))
}
