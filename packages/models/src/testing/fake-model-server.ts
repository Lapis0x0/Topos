import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'

export interface FakeRequest {
  method: string
  path: string
  headers: IncomingMessage['headers']
  body: Record<string, unknown>
  /** Whether the one who asked hung up before the answer was over. */
  cut: boolean
}

export interface FakeModelServer {
  /** Without a path: `${url}/v1` is where OpenAI's protocols are. */
  url: string
  /** The only key it takes. */
  key: string
  requests: FakeRequest[]
  stop(): Promise<void>
}

/** What `GET /v1/models` lists. What each does is in its name. */
const MODELS = ['fake-answer', 'fake-endless', 'fake-silent', 'fake-broken', 'fake-embedding']

/**
 * A model provider for tests, on this machine: it speaks the four protocols
 * as far as a single answer needs, and remembers what it was asked and
 * whether the connection was cut.
 *
 * `fake-answer` says "Hello there"; `fake-endless` goes on until nobody
 * listens; `fake-silent` never begins; `fake-broken` refuses, repeating the
 * key it was given as some providers do.
 */
export async function startFakeModelServer(key = 'sk-fake-0123456789'): Promise<FakeModelServer> {
  const requests: FakeRequest[] = []
  const server = createServer((request, response) => {
    void answer(request, response).catch((error: unknown) => response.destroy(error as Error))
  })

  async function answer(incoming: IncomingMessage, response: ServerResponse): Promise<void> {
    let text = ''
    for await (const part of incoming) text += String(part)
    const { pathname } = new URL(incoming.url!, 'http://fake')
    const body = (text ? JSON.parse(text) : {}) as Record<string, unknown>
    const request: FakeRequest = { method: incoming.method!, path: pathname, headers: incoming.headers, body, cut: false }
    requests.push(request)
    response.on('close', () => (request.cut = !response.writableFinished))

    const given = [
      incoming.headers.authorization?.replace(/^Bearer /, ''),
      incoming.headers['x-api-key'],
      incoming.headers['x-goog-api-key'],
    ].find((value) => value !== undefined)
    const json = (status: number, value: unknown) =>
      response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(value))
    if (given !== key) return void json(401, { error: { message: `Incorrect API key provided: ${String(given)}` } })

    if (pathname === '/v1/models') return void json(200, { data: MODELS.map((id) => ({ id })) })
    if (pathname === '/v1/embeddings')
      return void json(200, {
        data: [body.input]
          .flat()
          .map((_, index) => ({ index, embedding: [index, 0.5, 1] }))
          .reverse(),
      })

    const protocol = PROTOCOLS.find(({ path }) => path.test(pathname))
    if (!protocol) return void json(404, { error: { message: `no such path: ${pathname}` } })
    const model = String(body.model ?? /models\/([^:]+):/.exec(pathname)?.[1])
    if (model === 'fake-broken') return void json(400, { error: { message: `bad request signed with ${key}` } })
    if (model === 'fake-silent') return
    response.writeHead(200, { 'content-type': 'text/event-stream' })
    const send = (events: readonly SseEvent[]) => {
      for (const { event, data } of events) response.write(`${event ? `event: ${event}\n` : ''}data: ${JSON.stringify(data)}\n\n`)
    }
    send(protocol.start(model))
    if (model === 'fake-endless') {
      for (let n = 0; !response.destroyed; n++) {
        send(protocol.text(`${n} `))
        await new Promise((done) => setTimeout(done, 20))
      }
      return
    }
    for (const piece of ['Hello', ' there']) send(protocol.text(piece))
    send(protocol.end())
    response.end(protocol.done ? 'data: [DONE]\n\n' : undefined)
  }

  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    key,
    requests,
    stop: () =>
      new Promise((done) => {
        server.close(() => done())
        server.closeAllConnections()
      }),
  }
}

interface SseEvent {
  event?: string
  data: unknown
}

interface Protocol {
  path: RegExp
  start(model: string): SseEvent[]
  text(text: string): SseEvent[]
  end(): SseEvent[]
  done?: boolean
}

const completion = (choice: unknown, more = {}) => ({ data: { id: 'fake', object: 'chat.completion.chunk', choices: [choice], ...more } })
const typed = (data: { type: string } & Record<string, unknown>): SseEvent => ({ event: data.type, data })

const PROTOCOLS: readonly Protocol[] = [
  {
    path: /^\/v1\/chat\/completions$/,
    start: () => [completion({ index: 0, delta: { role: 'assistant', content: '' } })],
    text: (content) => [completion({ index: 0, delta: { content } })],
    end: () => [
      completion({ index: 0, delta: {}, finish_reason: 'stop' }, { usage: { prompt_tokens: 7, completion_tokens: 2, total_tokens: 9 } }),
    ],
    done: true,
  },
  {
    path: /^\/v1\/responses$/,
    start: (model) => [
      typed({ type: 'response.created', response: { id: 'fake', model, status: 'in_progress' } }),
      typed({
        type: 'response.output_item.added',
        output_index: 0,
        item: { type: 'message', id: 'msg', role: 'assistant', status: 'in_progress', content: [] },
      }),
      typed({
        type: 'response.content_part.added',
        item_id: 'msg',
        output_index: 0,
        content_index: 0,
        part: { type: 'output_text', text: '', annotations: [] },
      }),
    ],
    text: (delta) => [typed({ type: 'response.output_text.delta', item_id: 'msg', output_index: 0, content_index: 0, delta })],
    end: () => [
      typed({
        type: 'response.output_item.done',
        output_index: 0,
        item: {
          type: 'message',
          id: 'msg',
          role: 'assistant',
          status: 'completed',
          content: [{ type: 'output_text', text: 'Hello there', annotations: [] }],
        },
      }),
      typed({
        type: 'response.completed',
        response: { id: 'fake', status: 'completed', output: [], usage: { input_tokens: 7, output_tokens: 2, total_tokens: 9 } },
      }),
    ],
  },
  {
    path: /\/v1\/messages$/,
    start: (model) => [
      typed({
        type: 'message_start',
        message: {
          id: 'fake',
          type: 'message',
          role: 'assistant',
          model,
          content: [],
          stop_reason: null,
          usage: { input_tokens: 7, output_tokens: 0 },
        },
      }),
      typed({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }),
    ],
    text: (text) => [typed({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } })],
    end: () => [
      typed({ type: 'content_block_stop', index: 0 }),
      typed({ type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 2 } }),
      typed({ type: 'message_stop' }),
    ],
  },
  {
    path: /^\/v1beta\/models\/[^/]+:streamGenerateContent$/,
    start: () => [],
    text: (text) => [{ data: { candidates: [{ index: 0, content: { role: 'model', parts: [{ text }] } }] } }],
    end: () => [
      {
        data: {
          candidates: [{ index: 0, content: { role: 'model', parts: [] }, finishReason: 'STOP' }],
          usageMetadata: { promptTokenCount: 7, candidatesTokenCount: 2, totalTokenCount: 9 },
        },
      },
    ],
  },
]
