import { createServer, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'

export interface Reply {
  text?: string
  calls?: { name: string; input: unknown }[]
  /** Goes on with the text until nobody listens. */
  endless?: boolean
}

interface Asked {
  messages: { role: string; content: unknown }[]
  tools?: { function: { name: string } }[]
}

/** A model on this machine that says what a scenario told it to, in OpenAI's protocol. It calls tools, so an agent can work with it. */
export async function startScriptedModel() {
  const asked: Asked[] = []
  const replies: Reply[] = []
  // naming a conversation is asked beside the conversation, and takes nothing of what was planned
  const titling: Asked[] = []
  let title = ''
  const server = createServer((request, response) => {
    let body = ''
    request.on('data', (part: Buffer) => (body += part.toString()))
    request.on('end', () => {
      if (request.url === '/v1/models') return void response.end(JSON.stringify({ data: [{ id: 'scripted' }] }))
      const ask = JSON.parse(body) as Asked
      if (/title generator|标题生成器/.test(String(ask.messages[0]?.content))) {
        titling.push(ask)
        return void answer(response, { text: title })
      }
      asked.push(ask)
      void answer(response, replies.shift() ?? { text: 'Nothing was planned for this.' })
    })
  })

  async function answer(response: ServerResponse, { text = '', calls = [], endless }: Reply) {
    response.writeHead(200, { 'content-type': 'text/event-stream' })
    const send = (delta: object, finish: string | null = null, more = {}) =>
      response.write(
        `data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', choices: [{ index: 0, delta, finish_reason: finish }], ...more })}\n\n`,
      )
    send({ role: 'assistant', content: '' })
    for (const word of text.match(/\S+\s*/g) ?? []) send({ content: word })
    while (endless && !response.destroyed) {
      send({ content: 'on and ' })
      await new Promise((done) => setTimeout(done, 20))
    }
    calls.forEach(({ name, input }, index) =>
      send({
        tool_calls: [
          { index, id: `call-${asked.length}-${index}`, type: 'function', function: { name, arguments: JSON.stringify(input) } },
        ],
      }),
    )
    send({}, calls.length ? 'tool_calls' : 'stop', { usage: { prompt_tokens: 1200, completion_tokens: 20, total_tokens: 1220 } })
    response.end('data: [DONE]\n\n')
  }

  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`
  return {
    asked,
    titling,
    /** What it names conversations; nothing by default. */
    nameThem: (next: string) => void (title = next),
    /** What it answers next, one for each time it is asked. */
    plan: (...next: Reply[]) => void replies.push(...next),
    url,
    stop: () =>
      new Promise<void>((done) => {
        server.close(() => done())
        server.closeAllConnections()
      }),
  }
}
