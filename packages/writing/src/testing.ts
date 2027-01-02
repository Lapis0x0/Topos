import { Service, type Context } from '@topos/cordis'
import type { Models, ModelRef, TextRequest } from './models.ts'

/** A model whose answers the test writes, piece by piece. */
export class FakeModels extends Service implements Models {
  configured = true
  readonly requests: (TextRequest & { say(text: string): Promise<void>; end(): Promise<void>; fail(error: Error): Promise<void> })[] = []

  constructor(ctx: Context) {
    super(ctx, 'models')
  }

  get last() {
    return this.requests.at(-1)!
  }

  resolve(): ModelRef | null {
    return this.configured ? { provider: 'fake', model: 'fake' } : null
  }

  async *stream(request: TextRequest): AsyncIterable<string> {
    const queue: (string | Error | null)[] = []
    let wake = () => {}
    const put = async (item: string | Error | null) => {
      queue.push(item)
      wake()
      // let what reads the stream have it
      for (let i = 0; i < 5; i++) await Promise.resolve()
      await new Promise((done) => setTimeout(done, 0))
    }
    this.requests.push({ ...request, say: put, end: () => put(null), fail: put })
    request.signal?.addEventListener('abort', () => void put(new DOMException('aborted', 'AbortError')))
    for (;;) {
      if (queue.length === 0) await new Promise<void>((resolve) => (wake = resolve))
      const item = queue.shift()
      if (item === null) return
      if (item instanceof Error) throw item
      if (item) yield item
    }
  }
}
