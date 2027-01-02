import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'

const DIMENSION = 64

/** A bag-of-words vector: texts that share words are similar, which is all a test needs. */
export function fakeVector(text: string): number[] {
  const vector = new Array<number>(DIMENSION).fill(0)
  vector[0] = 0.1
  for (const word of text.toLowerCase().match(/\p{Script=Han}|[\p{L}\p{N}]+/gu) ?? []) {
    let hash = 0
    for (const char of word) hash = (hash * 31 + char.codePointAt(0)!) % 1_000_003
    vector[1 + (hash % (DIMENSION - 1))]! += 1
  }
  return vector
}

export interface FakeEmbeddings {
  url: string
  /** The texts asked for, in order. */
  inputs: string[]
  /** Answer with this status instead, for a text it matches. */
  fail: ((text: string) => number | undefined) | null
  close(): Promise<void>
}

/** An OpenAI-compatible `/embeddings` endpoint on this machine. */
export async function fakeEmbeddings(): Promise<FakeEmbeddings> {
  const server = createServer((request, response) => {
    let body = ''
    request.on('data', (chunk) => (body += chunk))
    request.on('end', () => {
      const { input } = JSON.parse(body) as { input: string }
      fake.inputs.push(input)
      const status = fake.fail?.(input)
      if (status) return void response.writeHead(status).end('refused')
      response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ data: [{ embedding: fakeVector(input) }] }))
    })
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  const fake: FakeEmbeddings = {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`,
    inputs: [],
    fail: null,
    close: () => new Promise((done) => server.close(() => done())),
  }
  return fake
}
