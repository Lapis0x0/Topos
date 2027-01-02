import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ModelError, type TextRequest } from '@topos/models/shared'
import { generateTitle } from './title.ts'

const models = (...answers: (string | Error)[]) => {
  const requests: TextRequest[] = []
  return {
    requests,
    resolve: () => ({ provider: 'p', model: 'm' }),
    async *stream(request: TextRequest) {
      requests.push(request)
      const answer = answers.shift()!
      if (answer instanceof Error) throw answer
      yield* answer.split('|')
    },
  }
}

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

describe('generateTitle', () => {
  it('asks the title model about the first message, and takes the quotes off', async () => {
    const model = models('"Orchard| notes"\n')
    expect(await generateTitle(model, 'How do I prune apples?', 'Name it.')).toBe('Orchard notes')
    expect(model.requests[0]).toMatchObject({
      model: 'title',
      system: 'Name it.',
      messages: [{ role: 'user', content: 'User first message:\nHow do I prune apples?' }],
    })
  })

  it('asks nothing when no model is set up', async () => {
    const model = { ...models(), resolve: () => null }
    expect(await generateTitle(model, 'Hi', 'Name it.')).toBeNull()
    expect(model.requests).toHaveLength(0)
  })

  it('tries again after a failure that may pass', async () => {
    const model = models(new ModelError('upstream', 'busy', 503), 'Apples')
    const title = generateTitle(model, 'Hi', 'Name it.')
    await vi.runAllTimersAsync()
    expect(await title).toBe('Apples')
  })

  it('gives up at once when trying again cannot help', async () => {
    const model = models(new ModelError('upstream', 'no such model', 404))
    await expect(generateTitle(model, 'Hi', 'Name it.')).rejects.toThrow('no such model')
    expect(model.requests).toHaveLength(1)
  })
})
